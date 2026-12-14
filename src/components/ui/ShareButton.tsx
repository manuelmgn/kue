"use client";

import { useEffect, useRef, useState } from "react";
import { HairlineButton, type HairlineButtonProps } from "@/components/ui/HairlineButton";
import { shareOrCopyUrl } from "@/domain/share";
import { useI18n } from "@/i18n/context";

interface ShareButtonProps {
  url: string;
  title: string;
  text?: string;
  label?: string;
  size?: HairlineButtonProps["size"];
  variant?: HairlineButtonProps["variant"];
  menuItem?: boolean;
  className?: string;
}

type ShareStatus = "idle" | "copied" | "error";

export function ShareButton({
  url,
  title,
  text,
  label,
  size = "sm",
  variant = "default",
  menuItem = false,
  className = "",
}: ShareButtonProps) {
  const { dict } = useI18n();
  const [status, setStatus] = useState<ShareStatus>("idle");
  const timeoutRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };
  }, []);

  const handleShare = async () => {
    const outcome = await shareOrCopyUrl({ title, ...(text ? { text } : {}), url });
    if (!mountedRef.current) {
      return;
    }
    if (outcome === "shared" || outcome === "cancelled") {
      setStatus("idle");
      return;
    }

    setStatus(outcome === "copied" ? "copied" : "error");
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setStatus("idle");
      }
    }, 2200);
  };

  if (menuItem) {
    return (
      <button
        type="button"
        role="menuitem"
        onClick={() => void handleShare()}
        className={`flex w-full cursor-pointer items-center justify-between gap-2 border-b border-line px-3.5 py-2.5 text-left font-mono text-[0.72rem] uppercase tracking-[0.06em] text-ink transition-colors hover:bg-surface-elevated ${className}`}
      >
        <span>{label ?? dict.share.action}</span>
        <span
          role="status"
          aria-live="polite"
          className={
            status === "idle"
              ? "sr-only"
              : `text-[0.64rem] tracking-[0.05em] ${
                  status === "error" ? "text-ink" : "text-ink-muted"
                }`
          }
        >
          {status === "copied" ? dict.share.copied : status === "error" ? dict.share.error : ""}
        </span>
      </button>
    );
  }

  return (
    <span className={`inline-flex items-center ${status !== "idle" ? "gap-2" : ""} ${className}`}>
      <HairlineButton
        type="button"
        size={size}
        variant={variant}
        onClick={() => void handleShare()}
      >
        {label ?? dict.share.action}
      </HairlineButton>
      <span
        role="status"
        aria-live="polite"
        className={
          status === "idle"
            ? "sr-only"
            : `font-mono text-[0.64rem] uppercase tracking-[0.05em] ${
                status === "error" ? "text-ink" : "text-ink-muted"
              }`
        }
      >
        {status === "copied" ? dict.share.copied : status === "error" ? dict.share.error : ""}
      </span>
    </span>
  );
}
