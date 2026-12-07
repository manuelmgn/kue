"use client";

import { useRef, useState } from "react";
import { HairlineButton } from "@/components/ui/HairlineButton";
import type { LegacyBlobArtworkCounts } from "@/server/sync/migrate-blob-artwork";

interface AdminBlobMigrationBannerProps {
  initialCounts: LegacyBlobArtworkCounts;
}

interface BatchApiResponse {
  result: {
    artists: {
      scanned: number;
      migrated: number;
      unresolved: number;
      skipped: number;
      errors: number;
    };
    albums: {
      scanned: number;
      migrated: number;
      unresolved: number;
      skipped: number;
      errors: number;
    };
    blobsDeleted: number;
    unresolvedArtistIds: string[];
    unresolvedAlbumIds: string[];
    erroredArtistIds: string[];
    erroredAlbumIds: string[];
    stoppedByDeadline: boolean;
  };
  remaining: LegacyBlobArtworkCounts;
  remainingActionable: LegacyBlobArtworkCounts;
  hasMore: boolean;
  error?: string;
}

interface CumulativeTotals {
  batches: number;
  migrated: number;
  blobsDeleted: number;
  unresolved: number;
  errors: number;
}

const BATCH_LIMIT = 25;

export function AdminBlobMigrationBanner({ initialCounts }: AdminBlobMigrationBannerProps) {
  const [counts, setCounts] = useState<LegacyBlobArtworkCounts>(initialCounts);
  const [actionableRemaining, setActionableRemaining] = useState<number>(initialCounts.total);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState<CumulativeTotals>({
    batches: 0,
    migrated: 0,
    blobsDeleted: 0,
    unresolved: 0,
    errors: 0,
  });

  const stopRequestedRef = useRef(false);
  const excludeArtistIdsRef = useRef<Set<string>>(new Set());
  const excludeAlbumIdsRef = useRef<Set<string>>(new Set());

  if (initialCounts.total === 0 && !finished) {
    return null;
  }

  const handleStop = () => {
    stopRequestedRef.current = true;
  };

  const handleRun = async () => {
    if (running) {
      return;
    }
    stopRequestedRef.current = false;
    setRunning(true);
    setFinished(false);
    setError(null);

    try {
      while (!stopRequestedRef.current) {
        const response = await fetch("/api/admin/migrate-blob-artwork", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            limit: BATCH_LIMIT,
            dryRun: false,
            excludeArtistIds: Array.from(excludeArtistIdsRef.current),
            excludeAlbumIds: Array.from(excludeAlbumIdsRef.current),
          }),
        });

        const payload = (await response.json().catch(() => null)) as BatchApiResponse | null;
        if (!response.ok || !payload?.result) {
          throw new Error(payload?.error || `HTTP ${response.status}`);
        }

        const { result, remaining, hasMore } = payload;
        for (const id of result.unresolvedArtistIds) {
          excludeArtistIdsRef.current.add(id);
        }
        for (const id of result.erroredArtistIds) {
          excludeArtistIdsRef.current.add(id);
        }
        for (const id of result.unresolvedAlbumIds) {
          excludeAlbumIdsRef.current.add(id);
        }
        for (const id of result.erroredAlbumIds) {
          excludeAlbumIdsRef.current.add(id);
        }

        setCounts(remaining);
        setActionableRemaining(payload.remainingActionable.total);
        setTotals((prev) => ({
          batches: prev.batches + 1,
          migrated: prev.migrated + result.artists.migrated + result.albums.migrated,
          blobsDeleted: prev.blobsDeleted + result.blobsDeleted,
          unresolved: prev.unresolved + result.artists.unresolved + result.albums.unresolved,
          errors: prev.errors + result.artists.errors + result.albums.errors,
        }));

        if (!hasMore) {
          setFinished(true);
          break;
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error durante la migración de Blob");
    } finally {
      setRunning(false);
    }
  };

  const progressPct = finished
    ? 100
    : initialCounts.total > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(((initialCounts.total - actionableRemaining) / initialCounts.total) * 100),
          ),
        )
      : 100;

  return (
    <section
      aria-label="Migración de artwork legacy en Vercel Blob"
      className="border-b border-line bg-surface px-5 py-4 sm:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
            Mantenimiento Vercel Blob · 0 Advanced Operations
          </div>
          <p className="mt-1 font-mono text-xs text-ink">
            {finished
              ? `Migración completada: ${totals.blobsDeleted} blobs eliminados · ${counts.total} conservados sin URL externa.`
              : `${counts.total} imágenes legacy aún en Blob (${counts.artists} artistas · ${counts.albums} álbumes).`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <HairlineButton variant="default" size="sm" onClick={handleStop}>
              Detener
            </HairlineButton>
          ) : !finished ? (
            <HairlineButton
              variant="acid"
              size="sm"
              disabled={counts.total === 0}
              onClick={() => void handleRun()}
            >
              {totals.batches > 0 ? "Continuar migración" : "Migrar y limpiar Blob"}
            </HairlineButton>
          ) : null}
        </div>
      </div>

      {running || totals.batches > 0 ? (
        <div className="mt-3 space-y-1.5">
          <div className="h-1.5 w-full overflow-hidden border border-line bg-bg">
            <div
              className="h-full bg-acid transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.66rem] uppercase tracking-[0.05em] text-ink-muted">
            <span>Lotes: {totals.batches}</span>
            <span>Migrados: {totals.migrated}</span>
            <span>Blobs eliminados: {totals.blobsDeleted}</span>
            {totals.unresolved > 0 ? <span>Sin URL externa: {totals.unresolved}</span> : null}
            {totals.errors > 0 ? <span>Errores: {totals.errors}</span> : null}
            {running ? <span>Procesando… no cierres esta pestaña</span> : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 font-mono text-xs text-ink">
          Error en el lote: {error}
        </p>
      ) : null}
    </section>
  );
}
