"use client";

import { useRef, useState } from "react";
import { forceArtistPhotoSearchAction } from "@/actions/artist-actions";
import { useI18n } from "@/i18n/context";

interface ArtistPhotoAdminControlsProps {
  artistId: string;
  hasPhoto: boolean;
  onChanged: () => void;
}

const buttonClass =
  "cursor-pointer font-mono text-[0.66rem] text-ink-muted underline underline-offset-4 transition-colors hover:text-acid disabled:cursor-not-allowed disabled:opacity-50";

/** Admin-only: upload a photo (locks it against automatic searches), force a new search, or remove it. */
export function ArtistPhotoAdminControls({
  artistId,
  hasPhoto,
  onChanged,
}: ArtistPhotoAdminControlsProps) {
  const { dict } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "search" | "remove" | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const handleUpload = async (file: File) => {
    setBusy("upload");
    setMessage(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(`/api/artists/${encodeURIComponent(artistId)}/photo`, {
        method: "POST",
        body,
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? dict.drawer.photoError);
      }
      setMessage({ text: dict.drawer.photoUpdated, isError: false });
      onChanged();
    } catch (error: unknown) {
      setMessage({
        text: error instanceof Error ? error.message : dict.drawer.photoError,
        isError: true,
      });
    } finally {
      setBusy(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleForceSearch = async () => {
    setBusy("search");
    setMessage(null);
    const result = await forceArtistPhotoSearchAction(artistId);
    if (result.ok) {
      setMessage({ text: dict.drawer.photoSearchQueued, isError: false });
      onChanged();
    } else {
      setMessage({ text: result.error, isError: true });
    }
    setBusy(null);
  };

  const handleRemove = async () => {
    setBusy("remove");
    setMessage(null);
    try {
      const response = await fetch(`/api/artists/${encodeURIComponent(artistId)}/photo`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? dict.drawer.photoError);
      }
      setMessage({ text: dict.drawer.photoSearchQueued, isError: false });
      onChanged();
    } catch (error: unknown) {
      setMessage({
        text: error instanceof Error ? error.message : dict.drawer.photoError,
        isError: true,
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void handleUpload(file);
            }
          }}
        />
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => fileInputRef.current?.click()}
          className={buttonClass}
        >
          {busy === "upload" ? dict.drawer.photoUploading : dict.drawer.photoUpload}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void handleForceSearch()}
          className={buttonClass}
        >
          {busy === "search" ? dict.drawer.photoSearching : dict.drawer.photoForceSearch}
        </button>
        {hasPhoto ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleRemove()}
            className={buttonClass}
          >
            {dict.drawer.photoRemove}
          </button>
        ) : null}
      </div>
      {message ? (
        <p
          role={message.isError ? "alert" : "status"}
          className={`font-mono text-[0.64rem] ${message.isError ? "text-red-500" : "text-ink-muted"}`}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
