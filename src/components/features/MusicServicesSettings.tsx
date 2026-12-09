"use client";

import { useRef, useState } from "react";
import { updateMusicServicesAction } from "@/actions/settings-actions";
import { useMusicServices } from "@/components/features/MusicServicesContext";
import { StatusBanner } from "@/components/ui/StatusBanner";
import {
  ALL_MUSIC_SERVICES,
  MAX_MUSIC_SERVICES,
  MIN_MUSIC_SERVICES,
  MUSIC_SERVICE_LABELS,
  type MusicServiceId,
} from "@/domain/music-services";
import { useI18n } from "@/i18n/context";

export function MusicServicesSettings() {
  const { dict } = useI18n();
  const { services, setServices } = useMusicServices();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const committedServicesRef = useRef<MusicServiceId[]>(services);

  const handleToggle = async (serviceId: MusicServiceId) => {
    setError(null);
    setNotice(null);

    const isActive = services.includes(serviceId);
    if (isActive && services.length <= MIN_MUSIC_SERVICES) {
      setError(dict.settings.musicServicesMinHint);
      return;
    }
    if (!isActive && services.length >= MAX_MUSIC_SERVICES) {
      setError(dict.settings.musicServicesMaxHint);
      return;
    }

    const nextServices = isActive
      ? services.filter((id) => id !== serviceId)
      : ALL_MUSIC_SERVICES.filter((id) => id === serviceId || services.includes(id));

    if (nextServices.length < MIN_MUSIC_SERVICES || nextServices.length > MAX_MUSIC_SERVICES) {
      return;
    }

    const seq = ++requestSeqRef.current;
    setServices(nextServices);

    try {
      const res = await updateMusicServicesAction({ services: nextServices });
      if (seq !== requestSeqRef.current) {
        return;
      }
      if (!res.ok) {
        setServices(committedServicesRef.current);
        setError(res.error);
        return;
      }
      committedServicesRef.current = res.data.services;
      setServices(res.data.services);
      setNotice(dict.settings.musicServicesSaved);
    } catch {
      if (seq !== requestSeqRef.current) {
        return;
      }
      setServices(committedServicesRef.current);
      setError(dict.common.unexpectedError);
    }
  };

  return (
    <section aria-labelledby="settings-music-services-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2
            id="settings-music-services-heading"
            className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
          >
            {dict.settings.musicServicesSectionTitle}
          </h2>
          <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">
            {dict.settings.musicServicesDescription}
          </p>
        </div>
        <span className="border border-line px-2 py-0.5 font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
          {dict.settings.musicServicesCount(services.length, MAX_MUSIC_SERVICES)}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ALL_MUSIC_SERVICES.map((serviceId) => {
          const isActive = services.includes(serviceId);
          const lockedMin = isActive && services.length <= MIN_MUSIC_SERVICES;
          const lockedMax = !isActive && services.length >= MAX_MUSIC_SERVICES;
          const isLocked = lockedMin || lockedMax;
          return (
            <button
              key={serviceId}
              type="button"
              aria-pressed={isActive}
              disabled={isLocked}
              onClick={() => void handleToggle(serviceId)}
              className={`flex items-center justify-between gap-3 border p-4 text-left transition-colors ${
                isActive
                  ? "border-acid bg-acid text-acid-ink"
                  : "border-line bg-surface text-ink hover:border-ink"
              } ${isLocked ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
            >
              <div>
                <div className="font-display text-lg font-extrabold leading-tight">
                  {MUSIC_SERVICE_LABELS[serviceId]}
                </div>
                {serviceId === "youtubeLive" ? (
                  <div
                    className={`mt-1 font-mono text-[0.66rem] uppercase tracking-[0.06em] ${
                      isActive ? "text-acid-ink/80" : "text-ink-muted"
                    }`}
                  >
                    {dict.settings.musicServicesYoutubeLiveNote}
                  </div>
                ) : null}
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

      {services.length <= MIN_MUSIC_SERVICES && !error ? (
        <p className="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
          {dict.settings.musicServicesMinHint}
        </p>
      ) : null}

      {services.length >= MAX_MUSIC_SERVICES && !error ? (
        <p className="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
          {dict.settings.musicServicesMaxHint}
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

      {notice ? <StatusBanner>{notice}</StatusBanner> : null}
    </section>
  );
}
