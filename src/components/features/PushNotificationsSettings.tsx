"use client";

import { useEffect, useState } from "react";
import type { PushDeviceDTO, PushPreferencesDTO, PushStatusDTO } from "@/components/features/types";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { formatShortDateTime } from "@/domain/date-format";
import { hashPushEndpoint, urlBase64ToUint8Array } from "@/domain/push";
import { isIosDevice, isStandalonePwa, isWebPushSupported } from "@/domain/pwa-client";
import { useI18n } from "@/i18n/context";

interface PushNotificationsSettingsProps {
  initialStatus: PushStatusDTO;
}

type PushUiState =
  | "checking"
  | "insecure"
  | "ios-install-required"
  | "unsupported"
  | "denied"
  | "inactive"
  | "active";

function keysEqual(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) {
    return false;
  }
  const view = new Uint8Array(a);
  for (let i = 0; i < view.length; i += 1) {
    if (view[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function PushNotificationsSettings({ initialStatus }: PushNotificationsSettingsProps) {
  const { locale, dict } = useI18n();
  const [vapidPublicKey, setVapidPublicKey] = useState(initialStatus.vapidPublicKey);
  const [preferences, setPreferences] = useState<PushPreferencesDTO>(initialStatus.preferences);
  const [devices, setDevices] = useState<PushDeviceDTO[]>(initialStatus.devices);
  const [uiState, setUiState] = useState<PushUiState>("checking");
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [currentDeviceHash, setCurrentDeviceHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [savingPref, setSavingPref] = useState<keyof PushPreferencesDTO | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const detect = async () => {
      if (typeof window === "undefined") {
        return;
      }
      if (!window.isSecureContext) {
        if (!cancelled) setUiState("insecure");
        return;
      }

      const ios = isIosDevice();
      const standalone = isStandalonePwa();

      // On iOS / iPadOS (16.4+), Web Push is ONLY exposed inside installed Home Screen PWAs
      if (ios && !standalone && !isWebPushSupported()) {
        if (!cancelled) setUiState("ios-install-required");
        return;
      }

      if (!isWebPushSupported()) {
        if (!cancelled) setUiState(ios && !standalone ? "ios-install-required" : "unsupported");
        return;
      }

      if (Notification.permission === "denied") {
        if (!cancelled) setUiState("denied");
        return;
      }

      try {
        const reg =
          (await navigator.serviceWorker.getRegistration("/")) ??
          (await navigator.serviceWorker.register("/sw.js", {
            scope: "/",
            updateViaCache: "none",
          }));
        const existingSub = await reg.pushManager.getSubscription();
        if (cancelled) return;

        if (existingSub && Notification.permission === "granted") {
          const expectedKey = initialStatus.vapidPublicKey
            ? urlBase64ToUint8Array(initialStatus.vapidPublicKey)
            : null;
          const keyMatches =
            !expectedKey || keysEqual(existingSub.options?.applicationServerKey, expectedKey);

          const deviceHash = await hashPushEndpoint(existingSub.endpoint);
          if (cancelled) return;
          const isRegisteredOnServer = initialStatus.devices.some(
            (device) => device.endpointHash === deviceHash,
          );

          if (!keyMatches || !isRegisteredOnServer) {
            // Browser has a stale subscription or server no longer has it (e.g. deleted remotely)
            setCurrentEndpoint(null);
            setCurrentDeviceHash(null);
            setUiState("inactive");
          } else {
            setCurrentEndpoint(existingSub.endpoint);
            setCurrentDeviceHash(deviceHash);
            setUiState("active");
          }
        } else {
          setCurrentEndpoint(null);
          setCurrentDeviceHash(null);
          setUiState("inactive");
        }
      } catch {
        if (!cancelled) {
          setUiState(ios && !standalone ? "ios-install-required" : "inactive");
        }
      }
    };

    void detect();
    return () => {
      cancelled = true;
    };
  }, [initialStatus.devices, initialStatus.vapidPublicKey]);

  const refreshServerStatus = async () => {
    try {
      const res = await fetch("/api/push/subscription", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as PushStatusDTO;
      setVapidPublicKey(data.vapidPublicKey);
      setPreferences(data.preferences);
      setDevices(data.devices);
    } catch {
      // Keep current state on transient network failure
    }
  };

  const handleEnable = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      // Request permission directly inside click handler to satisfy iOS Safari & Android user-gesture rules
      const permission = await Notification.requestPermission();
      if (permission === "denied") {
        setUiState("denied");
        return;
      }
      if (permission !== "granted") {
        setUiState("inactive");
        return;
      }

      let activeKey = vapidPublicKey;
      if (!activeKey) {
        const statusRes = await fetch("/api/push/subscription", { cache: "no-store" });
        if (statusRes.ok) {
          const data = (await statusRes.json()) as PushStatusDTO;
          activeKey = data.vapidPublicKey;
          setVapidPublicKey(activeKey);
        }
      }

      if (!activeKey) {
        setError(dict.push.subscribeError);
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const expectedKey = urlBase64ToUint8Array(activeKey);
      let subscription = await registration.pushManager.getSubscription();
      if (subscription && !keysEqual(subscription.options?.applicationServerKey, expectedKey)) {
        // VAPID key rotated: unsubscribe stale browser subscription before re-subscribing
        await subscription.unsubscribe().catch(() => undefined);
        subscription = null;
      }
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey,
        });
      }

      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        setError(dict.push.subscribeError);
        return;
      }

      const saveRes = await fetch("/api/push/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          expirationTime: json.expirationTime ?? null,
          keys: {
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
          },
          locale,
        }),
      });

      if (!saveRes.ok) {
        const errData = (await saveRes.json().catch(() => null)) as { error?: string } | null;
        setError(errData?.error ?? dict.push.subscribeError);
        return;
      }

      setCurrentEndpoint(json.endpoint);
      setCurrentDeviceHash(await hashPushEndpoint(json.endpoint));
      setUiState("active");
      await refreshServerStatus();
    } catch {
      setError(dict.push.subscribeError);
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager?.getSubscription();
      const endpointToDelete = subscription?.endpoint ?? currentEndpoint;

      if (endpointToDelete) {
        await fetch("/api/push/subscription", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: endpointToDelete }),
        });
      }
      if (subscription) {
        await subscription.unsubscribe();
      }

      setCurrentEndpoint(null);
      setCurrentDeviceHash(null);
      setUiState("inactive");
      await refreshServerStatus();
    } catch {
      setError(dict.push.unsubscribeError);
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    if (sendingTest) return;
    setSendingTest(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = (await res.json().catch(() => null)) as {
        sent?: number;
        totalDevices?: number;
        error?: string;
      } | null;

      if (!res.ok) {
        setError(data?.error ?? dict.common.unexpectedError);
        return;
      }

      if (!data?.totalDevices) {
        setNotice(dict.push.testNoDevicesNotice);
      } else {
        setNotice(dict.push.testSentNotice(data.sent ?? 0));
      }
      await refreshServerStatus();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setSendingTest(false);
    }
  };

  const handleTogglePreference = async (key: keyof PushPreferencesDTO, nextValue: boolean) => {
    if (preferences[key] === nextValue || savingPref !== null) {
      return;
    }
    const prevValue = preferences[key];
    setPreferences((prev) => ({ ...prev, [key]: nextValue }));
    setSavingPref(key);
    setError(null);
    try {
      const res = await fetch("/api/push/subscription", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: nextValue }),
      });
      if (!res.ok) {
        setPreferences((prev) => ({ ...prev, [key]: prevValue }));
        setError(dict.common.saveError);
        return;
      }
      const data = (await res.json()) as { preferences: PushPreferencesDTO };
      setPreferences(data.preferences);
    } catch {
      setPreferences((prev) => ({ ...prev, [key]: prevValue }));
      setError(dict.common.unexpectedError);
    } finally {
      setSavingPref(null);
    }
  };

  const handleRemoveDevice = async (subscriptionId: string) => {
    if (removingId !== null) return;
    setRemovingId(subscriptionId);
    setError(null);
    try {
      const res = await fetch("/api/push/subscription", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });
      if (res.ok) {
        setDevices((prev) => {
          const remaining = prev.filter((d) => d.id !== subscriptionId);
          if (remaining.length === 0 && uiState === "active") {
            setUiState("inactive");
            setCurrentEndpoint(null);
          }
          return remaining;
        });
      }
    } finally {
      setRemovingId(null);
    }
  };

  const statusBadge = (() => {
    switch (uiState) {
      case "active":
        return { text: dict.push.statusActive, active: true };
      case "denied":
        return { text: dict.push.statusBlocked, active: false };
      case "ios-install-required":
        return { text: dict.push.statusIosInstallRequired, active: false };
      case "unsupported":
      case "insecure":
        return { text: dict.push.statusUnsupported, active: false };
      default:
        return { text: dict.push.statusInactive, active: false };
    }
  })();

  return (
    <section
      id="push"
      aria-labelledby="settings-push-heading"
      className="flex flex-col gap-4 border-t border-line pt-8"
    >
      <div>
        <h2
          id="settings-push-heading"
          className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
        >
          {dict.push.sectionTitle}
        </h2>
        <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">
          {dict.push.sectionDescription}
        </p>
      </div>

      <div className="border border-line bg-surface">
        {/* Device status & primary action */}
        <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="flex flex-col gap-1.5">
            <div>
              <span
                className={
                  statusBadge.active
                    ? "inline-block bg-acid px-2 py-0.5 font-mono text-[0.66rem] font-semibold uppercase tracking-[0.08em] text-acid-ink"
                    : "inline-block border border-line px-2 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                }
              >
                {statusBadge.text}
              </span>
            </div>

            {uiState === "denied" ? (
              <p className="font-serif text-[0.98rem] italic text-ink-muted">
                {dict.push.blockedHint}
              </p>
            ) : null}
            {uiState === "unsupported" ? (
              <p className="font-serif text-[0.98rem] italic text-ink-muted">
                {dict.push.unsupportedHint}
              </p>
            ) : null}
            {uiState === "insecure" ? (
              <p className="font-serif text-[0.98rem] italic text-ink-muted">
                {dict.push.insecureContextHint}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {uiState === "inactive" ? (
              <HairlineButton
                size="sm"
                variant="acid"
                disabled={busy}
                onClick={() => void handleEnable()}
              >
                {busy ? dict.push.enablingAction : dict.push.enableAction}
              </HairlineButton>
            ) : null}
            {uiState === "active" ? (
              <>
                <HairlineButton
                  size="sm"
                  variant="acid"
                  disabled={sendingTest || busy}
                  onClick={() => void handleSendTest()}
                >
                  {sendingTest ? dict.push.sendingTestAction : dict.push.sendTestAction}
                </HairlineButton>
                <HairlineButton size="sm" disabled={busy} onClick={() => void handleDisable()}>
                  {busy ? dict.push.disablingAction : dict.push.disableAction}
                </HairlineButton>
              </>
            ) : null}
          </div>
        </div>

        {/* iOS Safari install guide when not yet added to Home Screen */}
        {uiState === "ios-install-required" ? (
          <div className="border-t border-line bg-bg px-4 py-4 sm:px-5">
            <p className="font-display text-sm font-extrabold uppercase tracking-[-0.01em] text-ink">
              {dict.push.iosInstallTitle}
            </p>
            <ol className="mt-2 flex flex-col gap-1 font-mono text-xs text-ink-muted">
              <li>{dict.push.iosInstallStep1}</li>
              <li>{dict.push.iosInstallStep2}</li>
              <li>{dict.push.iosInstallStep3}</li>
            </ol>
          </div>
        ) : null}

        {/* Granular notification category preferences */}
        <div className="border-t border-line">
          {(
            [
              {
                key: "pushLineupUpdates" as const,
                label: dict.push.prefLineupLabel,
                hint: dict.push.prefLineupHint,
              },
              {
                key: "pushSocialActivity" as const,
                label: dict.push.prefSocialLabel,
                hint: dict.push.prefSocialHint,
              },
              {
                key: "pushGroupActivity" as const,
                label: dict.push.prefGroupLabel,
                hint: dict.push.prefGroupHint,
              },
              {
                key: "pushSetReminders" as const,
                label: dict.push.prefRemindersLabel,
                hint: dict.push.prefRemindersHint,
              },
            ] as const
          ).map((row) => {
            const isOn = preferences[row.key];
            const isBusy = savingPref !== null;
            return (
              <div
                key={row.key}
                className="flex flex-col justify-between gap-3 border-b border-line p-4 last:border-b-0 sm:flex-row sm:items-center sm:px-5"
              >
                <div className="min-w-0">
                  <div className="font-display text-base font-extrabold text-ink">{row.label}</div>
                  <p className="mt-0.5 font-serif text-[0.98rem] italic text-ink-muted">
                    {row.hint}
                  </p>
                </div>

                <div className="flex shrink-0 border border-line bg-bg">
                  <button
                    type="button"
                    aria-pressed={isOn}
                    disabled={isBusy}
                    onClick={() => void handleTogglePreference(row.key, true)}
                    className={`cursor-pointer border-r border-line px-3.5 py-2 font-mono text-[0.7rem] uppercase tracking-[0.08em] transition-colors disabled:opacity-50 ${
                      isOn ? "bg-acid font-semibold text-acid-ink" : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {dict.push.prefOn}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!isOn}
                    disabled={isBusy}
                    onClick={() => void handleTogglePreference(row.key, false)}
                    className={`cursor-pointer px-3.5 py-2 font-mono text-[0.7rem] uppercase tracking-[0.08em] transition-colors disabled:opacity-50 ${
                      !isOn ? "bg-ink font-semibold text-bg" : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {dict.push.prefOff}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Linked devices list */}
        {devices.length > 0 ? (
          <div className="border-t border-line bg-bg px-4 py-3 sm:px-5">
            <div className="mb-2 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
              {dict.push.devicesTitle(devices.length)}
            </div>
            <ul className="flex flex-col divide-y divide-line border border-line bg-surface">
              {devices.map((device) => {
                const isCurrent =
                  currentDeviceHash !== null && device.endpointHash === currentDeviceHash;
                return (
                  <li
                    key={device.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-mono text-xs font-medium text-ink">
                          {device.label}
                        </span>
                        {isCurrent ? (
                          <span className="bg-acid px-1.5 py-0.5 font-mono text-[0.58rem] font-semibold uppercase tracking-[0.06em] text-acid-ink">
                            {dict.push.thisDeviceBadge}
                          </span>
                        ) : null}
                      </div>
                      <div
                        suppressHydrationWarning
                        className="font-mono text-[0.64rem] uppercase tracking-[0.05em] text-ink-muted"
                      >
                        {device.locale} ·{" "}
                        {formatShortDateTime(device.lastUsedAt ?? device.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={removingId === device.id || isCurrent}
                      title={isCurrent ? dict.push.thisDeviceBadge : undefined}
                      onClick={() => void handleRemoveDevice(device.id)}
                      className="shrink-0 cursor-pointer border border-line bg-bg px-2.5 py-1 font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {dict.push.removeDeviceAction}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>

      {notice ? (
        <p
          role="status"
          className="border border-acid bg-surface px-4 py-2.5 font-mono text-xs text-ink"
        >
          {notice}
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="border border-line-strong bg-surface px-4 py-2.5 font-mono text-xs text-ink"
        >
          {error}
        </p>
      ) : null}
    </section>
  );
}
