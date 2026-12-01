"use client";

import { useEffect, useId, useRef, useState } from "react";
import { prepareFestivalLogoUploadFile } from "@/domain/avatar-client";
import { toMediaApiUrl } from "@/domain/media-url";
import { useI18n } from "@/i18n/context";

export async function syncFestivalLogoUpload(options: {
  festivalId: string;
  pendingFile: File | null;
  removeExisting: boolean;
  tooLargeMessage: string;
  fallbackErrorMessage: string;
}): Promise<{ ok: true; logoPath: string | null } | { ok: false; error: string }> {
  const { festivalId, pendingFile, removeExisting, tooLargeMessage, fallbackErrorMessage } =
    options;

  if (pendingFile) {
    let prepared: File;
    try {
      prepared = await prepareFestivalLogoUploadFile(pendingFile);
    } catch {
      return { ok: false, error: tooLargeMessage };
    }

    const formData = new FormData();
    formData.set("file", prepared);

    const response = await fetch(`/api/festivals/${encodeURIComponent(festivalId)}/logo`, {
      method: "POST",
      body: formData,
    });
    const payload = (await response.json().catch(() => ({}))) as {
      logoPath?: string | null;
      error?: string;
    };
    if (!response.ok || !payload.logoPath) {
      return { ok: false, error: payload.error ?? fallbackErrorMessage };
    }
    return { ok: true, logoPath: payload.logoPath };
  }

  if (removeExisting) {
    const response = await fetch(`/api/festivals/${encodeURIComponent(festivalId)}/logo`, {
      method: "DELETE",
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      return { ok: false, error: payload.error ?? fallbackErrorMessage };
    }
    return { ok: true, logoPath: null };
  }

  return { ok: true, logoPath: null };
}

interface FestivalLogoFieldProps {
  existingLogoPath?: string | null;
  pendingFile: File | null;
  markedForRemoval?: boolean;
  disabled?: boolean;
  onSelectFile: (file: File) => void;
  onClearLogo: () => void;
}

export function FestivalLogoField({
  existingLogoPath = null,
  pendingFile,
  markedForRemoval = false,
  disabled = false,
  onSelectFile,
  onClearLogo,
}: FestivalLogoFieldProps) {
  const { dict } = useI18n();
  const inputId = useId();
  const hintId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingFile) {
      setObjectUrl(null);
      return;
    }
    if (typeof URL.createObjectURL !== "function") {
      setObjectUrl(null);
      return;
    }
    const created = URL.createObjectURL(pendingFile);
    setObjectUrl(created);
    return () => {
      URL.revokeObjectURL(created);
    };
  }, [pendingFile]);

  const savedLogoUrl = !markedForRemoval ? toMediaApiUrl(existingLogoPath) : null;
  const previewSrc = objectUrl ?? savedLogoUrl;
  const hasAnyLogo = Boolean(pendingFile || savedLogoUrl);

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
      >
        {dict.catalog.logoLabel}
      </label>

      <div className="flex flex-wrap items-center gap-3">
        {previewSrc ? (
          <div className="flex h-12 w-12 shrink-0 items-center justify-center border border-line bg-bg p-1">
            {/* biome-ignore lint/performance/noImgElement: supports blob preview URLs and dynamic media endpoint */}
            <img src={previewSrc} alt="" className="max-h-full max-w-full object-contain" />
          </div>
        ) : pendingFile ? (
          <span className="border border-line bg-bg px-2.5 py-1.5 font-mono text-[0.68rem] text-ink">
            {pendingFile.name}
          </span>
        ) : null}

        <input
          ref={fileInputRef}
          id={inputId}
          name="logo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-describedby={hintId}
          disabled={disabled}
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = "";
            if (picked) {
              onSelectFile(picked);
            }
          }}
          className="sr-only"
        />

        <button
          type="button"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
          className="cursor-pointer border border-line bg-bg px-3 py-2 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink disabled:opacity-50"
        >
          {hasAnyLogo ? dict.catalog.changeLogoButton : dict.catalog.uploadLogoButton}
        </button>

        {hasAnyLogo ? (
          <button
            type="button"
            disabled={disabled}
            onClick={onClearLogo}
            className="cursor-pointer border border-line bg-bg px-2.5 py-2 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
          >
            {dict.catalog.removeLogoButton}
          </button>
        ) : null}
      </div>

      <span id={hintId} className="font-mono text-[0.64rem] text-ink-muted">
        {dict.catalog.logoHint}
      </span>
    </div>
  );
}
