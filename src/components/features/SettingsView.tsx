"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { changePasswordAction, logoutAction } from "@/actions/auth-actions";
import { updatePrivacyAction } from "@/actions/social-actions";
import { FeedbackSettings } from "@/components/features/FeedbackSettings";
import { MusicServicesSettings } from "@/components/features/MusicServicesSettings";
import { PushNotificationsSettings } from "@/components/features/PushNotificationsSettings";
import { PwaDiagnosticsSettings } from "@/components/features/PwaDiagnosticsSettings";
import { PwaInstallSettings } from "@/components/features/PwaInstallSettings";
import type {
  AuthUserDTO,
  PushStatusDTO,
  UserFeedbackItemDTO,
  UserPrivacySettingsDTO,
  UserProfileSummaryDTO,
} from "@/components/features/types";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { PageHeading } from "@/components/ui/MobileScrollHeader";
import { StatusBanner } from "@/components/ui/StatusBanner";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useMediaQuery } from "@/components/ui/useMediaQuery";
import { clearPendingMutations } from "@/domain/offline-queue";
import { unsubscribeCurrentDevicePush } from "@/domain/pwa-client";
import type { VisibilityScope } from "@/domain/schemas";
import {
  resolveSystemScheme,
  syncAppleStatusBarStyle,
  syncThemeColorMeta,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "@/domain/theme";
import type { Locale } from "@/i18n/config";
import { useI18n } from "@/i18n/context";

function readStoredTheme(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") {
      return stored;
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return "system";
}

function applyThemePreference(next: ThemePreference) {
  const metaContent = next === "system" ? "light dark" : next;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", metaContent);
  }
  syncThemeColorMeta(next, resolveSystemScheme());
  syncAppleStatusBarStyle(next, resolveSystemScheme());
  try {
    if (next === "system") {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    }
    window.dispatchEvent(new Event("kue-theme-change"));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface SettingsViewProps {
  currentUser: AuthUserDTO;
  initialProfile?: UserProfileSummaryDTO;
  initialPrivacy?: UserPrivacySettingsDTO;
  initialPushStatus?: PushStatusDTO;
  initialFeedback?: UserFeedbackItemDTO[];
  openFeedbackCount?: number;
  unreadNotificationsCount?: number;
  appVersion?: string;
}

export function SettingsView({
  currentUser,
  initialProfile,
  initialPrivacy,
  initialPushStatus,
  initialFeedback = [],
  openFeedbackCount = 0,
  unreadNotificationsCount = 0,
  appVersion,
}: SettingsViewProps) {
  const { locale, dict, setLocale } = useI18n();
  const router = useRouter();
  const formId = useId();
  const [theme, setTheme] = useState<ThemePreference>("system");
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)", true);
  const systemScheme: "dark" | "light" = prefersDark ? "dark" : "light";
  const [savingLocale, setSavingLocale] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const [privacy, setPrivacy] = useState<UserPrivacySettingsDTO>(
    initialPrivacy ?? {
      festivalsVisibility: "FRIENDS",
      ratingsVisibility: "FRIENDS",
      notesVisibility: "FRIENDS",
    },
  );
  const [savingPrivacyKey, setSavingPrivacyKey] = useState<keyof UserPrivacySettingsDTO | null>(
    null,
  );
  const [privacyError, setPrivacyError] = useState<string | null>(null);

  const [loggingOut, setLoggingOut] = useState(false);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  useEffect(() => {
    const syncTheme = () => {
      const pref = readStoredTheme();
      setTheme(pref);
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) {
        meta.setAttribute("content", pref === "system" ? "light dark" : pref);
      }
      syncThemeColorMeta(pref, resolveSystemScheme());
      syncAppleStatusBarStyle(pref, resolveSystemScheme());
    };
    syncTheme();

    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        syncTheme();
      }
    };

    window.addEventListener("kue-theme-change", syncTheme);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("kue-theme-change", syncTheme);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    if (theme === "system") {
      syncAppleStatusBarStyle("system", systemScheme);
    }
  }, [theme, systemScheme]);

  const handleLocaleSelect = async (next: Locale) => {
    if (next === locale || savingLocale) {
      return;
    }
    setSavingLocale(true);
    setSavedNotice(false);
    try {
      await setLocale(next);
      setSavedNotice(true);
    } catch {
      setSavedNotice(false);
    } finally {
      setSavingLocale(false);
    }
  };

  const handleThemeSelect = (next: ThemePreference) => {
    setTheme(next);
    applyThemePreference(next);
    setSavedNotice(true);
  };

  const handlePrivacyToggle = async (
    key: keyof UserPrivacySettingsDTO,
    nextValue: VisibilityScope,
  ) => {
    if (privacy[key] === nextValue || savingPrivacyKey !== null) {
      return;
    }
    const prevValue = privacy[key];
    setPrivacy((prev) => ({ ...prev, [key]: nextValue }));
    setSavingPrivacyKey(key);
    setPrivacyError(null);
    setSavedNotice(false);
    try {
      const res = await updatePrivacyAction({ [key]: nextValue });
      if (!res.ok) {
        setPrivacy((prev) => ({ ...prev, [key]: prevValue }));
        setPrivacyError(res.error);
        return;
      }
      setPrivacy(res.data);
      setSavedNotice(true);
    } catch {
      setPrivacy((prev) => ({ ...prev, [key]: prevValue }));
      setPrivacyError(dict.common.unexpectedError);
    } finally {
      setSavingPrivacyKey(null);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await unsubscribeCurrentDevicePush();
      await clearPendingMutations();
      if (typeof caches !== "undefined") {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
      }
      try {
        for (let i = localStorage.length - 1; i >= 0; i -= 1) {
          const key = localStorage.key(i);
          if (key?.startsWith("kue-festival-mode:")) {
            localStorage.removeItem(key);
          }
        }
      } catch {
        // Ignore storage errors in restricted contexts
      }
      await logoutAction();
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const handlePasswordChange = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);

    if (newPassword !== confirmNewPassword) {
      setPasswordError(dict.auth.passwordMismatch);
      return;
    }

    setSavingPassword(true);
    try {
      const res = await changePasswordAction({ currentPassword, newPassword });
      if (!res.ok) {
        setPasswordError(res.error);
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setShowPasswordForm(false);
      setPasswordNotice(dict.account.passwordUpdated);
    } catch {
      setPasswordError(dict.common.unexpectedError);
    } finally {
      setSavingPassword(false);
    }
  };

  const languageOptions: Array<{ value: Locale; label: string; meta: string }> = [
    {
      value: "gl",
      label: dict.settings.languageGlLabel,
      meta: dict.settings.languageGlMeta,
    },
    {
      value: "pt-PT",
      label: dict.settings.languagePtLabel,
      meta: dict.settings.languagePtMeta,
    },
    {
      value: "es-ES",
      label: dict.settings.languageEsLabel,
      meta: dict.settings.languageEsMeta,
    },
  ];

  const themeOptions: Array<{ value: ThemePreference; label: string; meta: string }> = [
    {
      value: "system",
      label: dict.settings.themeSystemLabel,
      meta: dict.settings.themeSystemMeta(systemScheme),
    },
    {
      value: "dark",
      label: dict.settings.themeDarkLabel,
      meta: dict.settings.themeDarkMeta,
    },
    {
      value: "light",
      label: dict.settings.themeLightLabel,
      meta: dict.settings.themeLightMeta,
    },
  ];

  return (
    <main className="flex w-full flex-col gap-7 px-4 py-6 sm:gap-8 sm:px-6 sm:py-8">
      <div className="border-b border-line pb-6">
        <PageHeading className="font-display text-[clamp(2rem,5vw,3.4rem)] font-extrabold uppercase leading-[0.95] tracking-[-0.03em]">
          {dict.settings.title}
        </PageHeading>
        <p className="mt-2 font-serif text-[1.25rem] italic text-ink-muted">
          {dict.settings.subtitle}
        </p>
      </div>

      {/* Account & Security Section */}
      <section aria-labelledby="settings-account-heading" className="flex flex-col gap-4">
        <div>
          <h2
            id="settings-account-heading"
            className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
          >
            {dict.account.sectionTitle}
          </h2>
          <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">
            {dict.account.sectionDescription}
          </p>
        </div>

        <div className="border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
            <div className="flex items-center gap-3.5">
              <UserAvatar
                avatarPath={initialProfile?.avatarPath ?? null}
                username={currentUser.username}
                displayName={initialProfile?.displayName ?? null}
                size="md"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink">
                    {initialProfile?.displayName || `@${currentUser.username}`}
                  </span>
                  <span
                    className={
                      currentUser.role === "ADMIN"
                        ? "bg-acid px-1.5 py-0.5 font-mono text-[0.64rem] font-semibold uppercase tracking-[0.08em] text-acid-ink"
                        : "border border-line px-1.5 py-0.5 font-mono text-[0.64rem] uppercase tracking-[0.08em] text-ink-muted"
                    }
                  >
                    {currentUser.role === "ADMIN" ? dict.account.roleAdmin : dict.account.roleUser}
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs text-ink-muted">
                  @{currentUser.username} · {currentUser.email}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {currentUser.role === "ADMIN" ? (
                <Link
                  href={openFeedbackCount > 0 ? "/admin?tab=feedback" : "/admin"}
                  className="inline-flex items-center gap-2 border border-acid bg-acid px-3.5 py-2 font-mono text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-acid-ink"
                >
                  <span>{dict.account.openAdminDashboard}</span>
                  {openFeedbackCount > 0 ? (
                    <span className="bg-acid-ink px-1.5 py-0.5 font-mono text-[0.62rem] leading-none text-acid">
                      {openFeedbackCount}
                    </span>
                  ) : null}
                </Link>
              ) : null}
              <HairlineButton
                size="sm"
                onClick={() => {
                  setPasswordError(null);
                  setPasswordNotice(null);
                  setShowPasswordForm((prev) => !prev);
                }}
              >
                {showPasswordForm ? dict.common.close : dict.account.changePasswordTitle}
              </HairlineButton>
              <HairlineButton size="sm" disabled={loggingOut} onClick={() => void handleLogout()}>
                {loggingOut ? dict.account.loggingOut : dict.account.logoutAction}
              </HairlineButton>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line bg-bg px-4 py-3 sm:px-5">
            <Link
              href={`/u/${encodeURIComponent(currentUser.username)}`}
              className="inline-flex border border-line px-3 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated"
            >
              {dict.account.openMyProfile}
            </Link>
            <Link
              href="/social"
              className="inline-flex border border-line px-3 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated"
            >
              {dict.account.openSocialHub}
            </Link>
            <Link
              href="/notifications"
              className={
                unreadNotificationsCount > 0
                  ? "inline-flex border border-acid bg-acid px-3 py-1.5 font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-acid-ink"
                  : "inline-flex border border-line px-3 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated"
              }
            >
              {dict.account.openNotifications(unreadNotificationsCount)}
            </Link>
          </div>

          {showPasswordForm ? (
            <form
              onSubmit={(event) => void handlePasswordChange(event)}
              className="flex flex-col gap-3 border-t border-line bg-bg p-4 sm:p-5"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${formId}-curr-pw`}
                    className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {dict.account.currentPasswordLabel}
                  </label>
                  <input
                    id={`${formId}-curr-pw`}
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    className="border border-line bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${formId}-new-pw`}
                    className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {dict.account.newPasswordLabel}
                  </label>
                  <input
                    id={`${formId}-new-pw`}
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    className="border border-line bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${formId}-conf-pw`}
                    className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {dict.account.confirmNewPasswordLabel}
                  </label>
                  <input
                    id={`${formId}-conf-pw`}
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(event) => setConfirmNewPassword(event.target.value)}
                    className="border border-line bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                  />
                </div>
              </div>

              {passwordError ? (
                <p
                  role="alert"
                  className="border border-line-strong bg-surface px-3 py-2 font-mono text-xs text-ink"
                >
                  {passwordError}
                </p>
              ) : null}

              <div className="flex justify-end">
                <HairlineButton type="submit" variant="acid" size="sm" disabled={savingPassword}>
                  {savingPassword ? dict.common.saving : dict.account.changePasswordSubmit}
                </HairlineButton>
              </div>
            </form>
          ) : null}
        </div>

        {passwordNotice ? (
          <p
            role="status"
            className="border border-acid bg-surface px-4 py-2.5 font-mono text-xs text-ink"
          >
            {passwordNotice}
          </p>
        ) : null}
      </section>

      {/* Push Notifications Section */}
      {initialPushStatus ? <PushNotificationsSettings initialStatus={initialPushStatus} /> : null}

      {/* PWA Install Section */}
      <PwaInstallSettings />

      {/* PWA cache diagnostics & offline cleanup */}
      <PwaDiagnosticsSettings />

      {/* Privacy Section */}
      <section
        id="privacy"
        aria-labelledby="settings-privacy-heading"
        className="flex flex-col gap-4 border-t border-line pt-8"
      >
        <div>
          <h2
            id="settings-privacy-heading"
            className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
          >
            {dict.privacy.sectionTitle}
          </h2>
          <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">
            {dict.privacy.sectionDescription}
          </p>
        </div>

        <div className="border border-line bg-surface">
          {(
            [
              {
                key: "festivalsVisibility" as const,
                label: dict.privacy.festivalsLabel,
                hint: dict.privacy.festivalsHint,
              },
              {
                key: "ratingsVisibility" as const,
                label: dict.privacy.ratingsLabel,
                hint: dict.privacy.ratingsHint,
              },
              {
                key: "notesVisibility" as const,
                label: dict.privacy.notesLabel,
                hint: dict.privacy.notesHint,
              },
            ] as const
          ).map((row) => {
            const currentScope = privacy[row.key];
            const isBusy = savingPrivacyKey !== null;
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
                    aria-pressed={currentScope === "FRIENDS"}
                    disabled={isBusy}
                    onClick={() => void handlePrivacyToggle(row.key, "FRIENDS")}
                    className={`cursor-pointer border-r border-line px-3.5 py-2 font-mono text-[0.7rem] uppercase tracking-[0.08em] transition-colors disabled:opacity-50 ${
                      currentScope === "FRIENDS"
                        ? "bg-acid font-semibold text-acid-ink"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {dict.privacy.scopeFriends}
                  </button>
                  <button
                    type="button"
                    aria-pressed={currentScope === "PRIVATE"}
                    disabled={isBusy}
                    onClick={() => void handlePrivacyToggle(row.key, "PRIVATE")}
                    className={`cursor-pointer px-3.5 py-2 font-mono text-[0.7rem] uppercase tracking-[0.08em] transition-colors disabled:opacity-50 ${
                      currentScope === "PRIVATE"
                        ? "bg-ink font-semibold text-bg"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {dict.privacy.scopePrivate}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {privacyError ? (
          <p
            role="alert"
            className="border border-line-strong bg-surface px-4 py-2.5 font-mono text-xs text-ink"
          >
            {privacyError}
          </p>
        ) : null}
      </section>

      <div className="grid grid-cols-1 gap-8 border-t border-line pt-8 desktop:grid-cols-2">
        <section aria-labelledby="settings-language-heading" className="flex flex-col gap-4">
          <div>
            <h2
              id="settings-language-heading"
              className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
            >
              {dict.settings.languageSectionTitle}
            </h2>
            <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">
              {dict.settings.languageDescription}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {languageOptions.map((option) => {
              const isActive = locale === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isActive}
                  disabled={savingLocale}
                  onClick={() => void handleLocaleSelect(option.value)}
                  className={`flex cursor-pointer items-center justify-between gap-4 border p-4 text-left transition-colors disabled:opacity-60 ${
                    isActive
                      ? "border-acid bg-acid text-acid-ink"
                      : "border-line bg-surface text-ink hover:border-ink"
                  }`}
                >
                  <div>
                    <div className="font-display text-lg font-extrabold leading-tight">
                      {option.label}
                    </div>
                    <div
                      className={`mt-1 font-mono text-[0.7rem] uppercase tracking-[0.06em] ${
                        isActive ? "text-acid-ink/80" : "text-ink-muted"
                      }`}
                    >
                      {option.meta}
                    </div>
                  </div>
                  {isActive ? (
                    <span className="shrink-0 border border-acid-ink px-2 py-0.5 font-mono text-[0.66rem] font-semibold uppercase tracking-[0.08em]">
                      {dict.settings.activeBadge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="settings-theme-heading"
          className="flex flex-col gap-4 border-t border-line pt-8 desktop:border-t-0 desktop:pt-0"
        >
          <div>
            <h2
              id="settings-theme-heading"
              className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
            >
              {dict.settings.themeSectionTitle}
            </h2>
            <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">
              {dict.settings.themeDescription}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {themeOptions.map((option) => {
              const isActive = theme === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleThemeSelect(option.value)}
                  className={`flex cursor-pointer items-center justify-between gap-3 border p-4 text-left transition-colors ${
                    isActive
                      ? "border-acid bg-acid text-acid-ink"
                      : "border-line bg-surface text-ink hover:border-ink"
                  }`}
                >
                  <div>
                    <div className="font-display text-lg font-extrabold leading-tight">
                      {option.label}
                    </div>
                    <div
                      className={`mt-1 font-mono text-[0.7rem] uppercase tracking-[0.06em] ${
                        isActive ? "text-acid-ink/80" : "text-ink-muted"
                      }`}
                    >
                      {option.meta}
                    </div>
                  </div>
                  {isActive ? (
                    <span className="shrink-0 border border-acid-ink px-2 py-0.5 font-mono text-[0.66rem] font-semibold uppercase tracking-[0.08em]">
                      {dict.settings.activeBadge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Music Services Preference Section */}
      <div className="border-t border-line pt-7">
        <MusicServicesSettings />
      </div>

      {/* Feedback & Bug Reports Section (for regular users) */}
      {currentUser.role === "USER" ? <FeedbackSettings initialItems={initialFeedback} /> : null}

      {savedNotice ? <StatusBanner>{dict.settings.savedNotice}</StatusBanner> : null}

      {appVersion ? (
        <footer className="border-t border-line pt-4 text-right font-mono text-[0.68rem] tracking-[0.08em] text-ink-muted/70">
          KUE v{appVersion}
        </footer>
      ) : null}
    </main>
  );
}
