"use client";

import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import {
  consumeDeferredInstallPrompt,
  copyTextToClipboard,
  detectIosBrowser,
  detectPwaPlatform,
  getDeferredInstallPrompt,
  type IosBrowser,
  isStandalonePwa,
  type PwaPlatform,
  subscribeInstallPromptChange,
  supportsWebInstallApi,
  triggerWebInstallApi,
} from "@/domain/pwa-client";
import { useI18n } from "@/i18n/context";

type InstallUiMode = "hidden" | "installed" | "promptable" | "guide";
type GuideDevice = "ios" | "android";

export function PwaInstallSettings() {
  const { dict } = useI18n();
  const mountedRef = useRef(true);
  const [mode, setMode] = useState<InstallUiMode>("hidden");
  const [platform, setPlatform] = useState<PwaPlatform>("desktop");
  const [iosBrowser, setIosBrowser] = useState<IosBrowser>("safari");
  const [guideDevice, setGuideDevice] = useState<GuideDevice>("android");
  const [pageUrl, setPageUrl] = useState("");
  const [installing, setInstalling] = useState(false);
  const [copying, setCopying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const syncMode = () => {
      if (isStandalonePwa()) {
        setMode("installed");
        return;
      }
      if (supportsWebInstallApi() || getDeferredInstallPrompt() !== null) {
        setMode("promptable");
        return;
      }
      setMode("guide");
    };

    const detectedPlatform = detectPwaPlatform();
    setPlatform(detectedPlatform);
    setIosBrowser(detectIosBrowser());
    setGuideDevice(detectedPlatform === "ios" ? "ios" : "android");
    setPageUrl(`${window.location.origin}/`);

    syncMode();
    const unsubscribe = subscribeInstallPromptChange(syncMode);
    const onAppInstalled = () => setMode("installed");
    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    mediaQuery?.addEventListener?.("change", syncMode);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      mountedRef.current = false;
      unsubscribe();
      mediaQuery?.removeEventListener?.("change", syncMode);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  if (mode === "hidden") {
    return null;
  }

  const handleInstallClick = async () => {
    if (installing) {
      return;
    }
    setInstalling(true);
    setStatusMessage(null);

    try {
      if (supportsWebInstallApi()) {
        // Call directly from the click handler to retain transient user activation
        await triggerWebInstallApi();
        if (!mountedRef.current) {
          return;
        }
        setStatusMessage(dict.pwa.installSuccessNotice);
        setMode("installed");
        return;
      }

      const promptEvent = consumeDeferredInstallPrompt();
      if (!promptEvent) {
        setMode("guide");
        return;
      }

      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (!mountedRef.current) {
        return;
      }
      if (outcome === "accepted") {
        setStatusMessage(dict.pwa.installSuccessNotice);
        setMode("installed");
      } else {
        setStatusMessage(dict.pwa.installCanceledNotice);
        if (!getDeferredInstallPrompt()) {
          setMode("guide");
        }
      }
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      if (error instanceof Error && error.name === "AbortError") {
        setStatusMessage(dict.pwa.installCanceledNotice);
      } else {
        setStatusMessage(dict.pwa.installErrorNotice);
      }
      if (!supportsWebInstallApi() && !getDeferredInstallPrompt()) {
        setMode("guide");
      }
    } finally {
      if (mountedRef.current) {
        setInstalling(false);
      }
    }
  };

  const handleCopyLink = async () => {
    if (copying || !pageUrl) {
      return;
    }
    setCopying(true);
    setStatusMessage(null);
    try {
      const copied = await copyTextToClipboard(pageUrl);
      if (mountedRef.current) {
        setStatusMessage(copied ? dict.pwa.installCopiedNotice : dict.pwa.installCopyErrorNotice);
      }
    } finally {
      if (mountedRef.current) {
        setCopying(false);
      }
    }
  };

  const copyLinkButton = (
    <button
      type="button"
      aria-disabled={copying}
      onClick={() => void handleCopyLink()}
      className="inline-flex w-fit cursor-pointer items-center justify-center border border-ink bg-transparent px-3 py-1.5 font-mono text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-ink transition-colors hover:bg-ink hover:text-bg aria-disabled:opacity-60"
    >
      {dict.pwa.installCopyLinkAction}
    </button>
  );

  const showIosOtherBrowserWarning = platform === "ios" && iosBrowser !== "safari";

  return (
    <section
      id="pwa"
      aria-labelledby="settings-pwa-heading"
      className="flex flex-col gap-4 border-t border-line pt-8"
    >
      <div>
        <h2
          id="settings-pwa-heading"
          className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
        >
          {dict.pwa.installSectionTitle}
        </h2>
        <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">
          {dict.pwa.installSectionDescription}
        </p>
      </div>

      <div className="border border-line bg-surface">
        <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
          <div>
            <span
              className={
                mode === "installed"
                  ? "inline-block bg-acid px-2 py-0.5 font-mono text-[0.66rem] font-semibold uppercase tracking-[0.08em] text-acid-ink"
                  : "inline-block border border-line px-2 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
              }
            >
              {mode === "installed"
                ? dict.pwa.installStatusInstalled
                : mode === "promptable"
                  ? dict.pwa.installStatusAvailable
                  : dict.pwa.installStatusGuide}
            </span>
          </div>

          {mode === "promptable" ? (
            <button
              type="button"
              aria-disabled={installing}
              onClick={() => void handleInstallClick()}
              className="inline-flex cursor-pointer items-center justify-center border border-acid bg-acid px-4 py-2 font-mono text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-acid-ink transition-opacity aria-disabled:opacity-60"
            >
              {installing ? dict.pwa.installingAction : dict.pwa.installAction}
            </button>
          ) : null}
        </div>

        {mode === "guide" ? (
          <div className="border-t border-line bg-bg px-4 py-4 sm:px-5">
            <p className="font-display text-sm font-extrabold uppercase tracking-[-0.01em] text-ink">
              {dict.pwa.installGuideTitle}
            </p>
            <p className="mt-1 font-serif text-[0.98rem] text-ink-muted">
              {dict.pwa.installGuideDescription}
            </p>

            <label
              htmlFor="pwa-guide-device"
              className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <span className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
                {dict.pwa.installGuideDeviceLabel}
              </span>
              <select
                id="pwa-guide-device"
                value={guideDevice}
                onChange={(event) => setGuideDevice(event.target.value as GuideDevice)}
                className="w-fit border border-line bg-surface px-3 py-1.5 font-mono text-xs text-ink"
              >
                <option value="ios">{dict.pwa.installGuideDeviceIos}</option>
                <option value="android">{dict.pwa.installGuideDeviceAndroid}</option>
              </select>
            </label>

            <div className="mt-3 border border-line bg-surface p-4">
              {guideDevice === "ios" ? (
                <div className="flex flex-col gap-3">
                  {showIosOtherBrowserWarning ? (
                    <div className="border border-acid bg-bg px-3 py-2.5">
                      <p className="font-display text-sm font-extrabold uppercase tracking-[-0.01em] text-ink">
                        {dict.pwa.installGuideIosOtherTitle}
                      </p>
                      <p className="mt-1 font-serif text-[0.98rem] text-ink-muted">
                        {dict.pwa.installGuideIosOtherBody}
                      </p>
                      <div className="mt-2">{copyLinkButton}</div>
                    </div>
                  ) : null}

                  <div>
                    <p className="font-display text-sm font-extrabold uppercase tracking-[-0.01em] text-ink">
                      {dict.pwa.installGuideIosSafariTitle}
                    </p>
                    <ol className="mt-2 flex flex-col gap-1 font-mono text-xs text-ink-muted">
                      <li>{dict.pwa.installGuideIosSafariStep1}</li>
                      <li>{dict.pwa.installGuideIosSafariStep2}</li>
                      <li>{dict.pwa.installGuideIosSafariStep3}</li>
                    </ol>
                  </div>

                  <p className="font-serif text-[0.92rem] italic text-ink-muted">
                    {dict.pwa.installGuideNotificationsNote}
                  </p>
                </div>
              ) : (
                <div>
                  <p className="font-display text-sm font-extrabold uppercase tracking-[-0.01em] text-ink">
                    {dict.pwa.installGuideAndroidTitle}
                  </p>
                  <ol className="mt-2 flex flex-col gap-1 font-mono text-xs text-ink-muted">
                    <li>{dict.pwa.installGuideAndroidStep1}</li>
                    <li>{dict.pwa.installGuideAndroidStep2}</li>
                    <li>{dict.pwa.installGuideAndroidStep3}</li>
                  </ol>
                </div>
              )}
            </div>
          </div>
        ) : null}

        {platform === "desktop" ? (
          <div className="border-t border-line bg-bg px-4 py-3 sm:px-5">
            <details className="border border-line bg-surface">
              <summary className="cursor-pointer px-4 py-3 font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-ink">
                {dict.pwa.installDesktopTitle}
              </summary>
              <div className="border-t border-line px-4 py-4">
                <p className="font-serif text-[0.98rem] text-ink-muted">
                  {dict.pwa.installDesktopBody}
                </p>
                {pageUrl ? (
                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="inline-flex w-fit bg-white p-2">
                      <QRCodeSVG
                        value={pageUrl}
                        size={132}
                        level="M"
                        bgColor="#ffffff"
                        fgColor="#000000"
                        title={dict.pwa.installQrTitle}
                      />
                    </div>
                    <div className="flex flex-col items-start gap-2">
                      <p className="font-serif text-[0.98rem] text-ink-muted">
                        {dict.pwa.installDesktopQrHint}
                      </p>
                      {copyLinkButton}
                    </div>
                  </div>
                ) : null}
              </div>
            </details>
          </div>
        ) : null}
      </div>

      {statusMessage ? (
        <p
          role="status"
          className="border border-line bg-surface px-4 py-2.5 font-mono text-xs text-ink"
        >
          {statusMessage}
        </p>
      ) : null}
    </section>
  );
}
