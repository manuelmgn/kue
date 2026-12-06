"use client";

import { useEffect, useState } from "react";
import {
  consumeDeferredInstallPrompt,
  getDeferredInstallPrompt,
  isIosDevice,
  isStandalonePwa,
  subscribeInstallPromptChange,
  supportsWebInstallApi,
  triggerWebInstallApi,
} from "@/domain/pwa-client";
import { useI18n } from "@/i18n/context";

type InstallUiMode = "hidden" | "installed" | "promptable" | "ios-guide";

export function PwaInstallSettings() {
  const { dict } = useI18n();
  const [mode, setMode] = useState<InstallUiMode>("hidden");
  const [installing, setInstalling] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const syncMode = () => {
      if (isStandalonePwa()) {
        setMode("installed");
        return;
      }
      if (supportsWebInstallApi() || getDeferredInstallPrompt() !== null) {
        setMode("promptable");
        return;
      }
      if (isIosDevice()) {
        setMode("ios-guide");
        return;
      }
      setMode("hidden");
    };

    syncMode();
    const unsubscribe = subscribeInstallPromptChange(syncMode);
    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    mediaQuery?.addEventListener?.("change", syncMode);

    return () => {
      unsubscribe();
      mediaQuery?.removeEventListener?.("change", syncMode);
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
        setStatusMessage(dict.pwa.installSuccessNotice);
        setMode("installed");
        return;
      }

      const promptEvent = consumeDeferredInstallPrompt();
      if (!promptEvent) {
        setMode("hidden");
        return;
      }

      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === "accepted") {
        setStatusMessage(dict.pwa.installSuccessNotice);
        setMode("installed");
      } else {
        setStatusMessage(dict.pwa.installCanceledNotice);
        if (!getDeferredInstallPrompt()) {
          setMode("hidden");
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        setStatusMessage(dict.pwa.installCanceledNotice);
      } else {
        setStatusMessage(dict.pwa.installErrorNotice);
      }
    } finally {
      setInstalling(false);
    }
  };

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
                : mode === "ios-guide"
                  ? dict.pwa.installStatusIos
                  : dict.pwa.installStatusAvailable}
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

        {mode === "ios-guide" ? (
          <div className="border-t border-line bg-bg px-4 py-4 sm:px-5">
            <ol className="flex flex-col gap-1 font-mono text-xs text-ink-muted">
              <li>{dict.push.iosInstallStep1}</li>
              <li>{dict.push.iosInstallStep2}</li>
              <li>{dict.push.iosInstallStep3}</li>
            </ol>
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
