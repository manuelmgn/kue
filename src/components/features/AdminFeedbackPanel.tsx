"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import {
  adminDeleteFeedbackAction,
  adminListFeedbackAction,
  adminUpdateFeedbackAction,
} from "@/actions/admin-actions";
import type { AdminFeedbackItemDTO, AdminFeedbackListDTO } from "@/components/features/types";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { formatDateTime } from "@/domain/date-format";
import { FEEDBACK_STATUSES, type FeedbackStatus, type FeedbackType } from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

interface AdminFeedbackPanelProps {
  initialData: AdminFeedbackListDTO;
  initialHighlightId?: string | undefined;
  onOpenCountChange: (nextOpenCount: number) => void;
}

type StatusFilter = "ALL" | FeedbackStatus;
type TypeFilter = "ALL" | FeedbackType;

export function AdminFeedbackPanel({
  initialData,
  initialHighlightId,
  onOpenCountChange,
}: AdminFeedbackPanelProps) {
  const { dict } = useI18n();
  const router = useRouter();
  const formId = useId();
  const f = dict.feedback;

  const [data, setData] = useState<AdminFeedbackListDTO>(initialData);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(initialData.page);
  const [loading, setLoading] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(initialHighlightId ?? null);
  const [statusDraft, setStatusDraft] = useState<FeedbackStatus>("OPEN");
  const [noteDraft, setNoteDraft] = useState("");

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminFeedbackItemDTO | null>(null);

  useEffect(() => {
    if (!initialHighlightId) {
      return;
    }
    const found = initialData.items.find((item) => item.id === initialHighlightId);
    if (found) {
      setExpandedId(found.id);
      setStatusDraft(found.status);
      setNoteDraft(found.adminNote);
    }
  }, [initialHighlightId, initialData.items]);

  const fetchList = useCallback(
    async (next: { status: StatusFilter; type: TypeFilter; query: string; page: number }) => {
      setLoading(true);
      setError(null);
      try {
        const res = await adminListFeedbackAction({
          status: next.status,
          type: next.type,
          query: next.query.trim() || undefined,
          page: next.page,
          pageSize: data.pageSize,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setData(res.data);
        setPage(res.data.page);
        onOpenCountChange(res.data.openCount);
      } catch {
        setError(dict.common.unexpectedError);
      } finally {
        setLoading(false);
      }
    },
    [data.pageSize, dict.common.unexpectedError, onOpenCountChange],
  );

  const handleFilterChange = (nextStatus: StatusFilter, nextType: TypeFilter) => {
    setStatusFilter(nextStatus);
    setTypeFilter(nextType);
    setPage(1);
    void fetchList({ status: nextStatus, type: nextType, query, page: 1 });
  };

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    void fetchList({ status: statusFilter, type: typeFilter, query, page: 1 });
  };

  const openEditor = (item: AdminFeedbackItemDTO) => {
    if (expandedId === item.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(item.id);
    setStatusDraft(item.status);
    setNoteDraft(item.adminNote);
    setError(null);
    setNotice(null);
  };

  const handleSaveItem = async (item: AdminFeedbackItemDTO) => {
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      const res = await adminUpdateFeedbackAction({
        feedbackId: item.id,
        status: statusDraft,
        adminNote: noteDraft,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const wasOpen = item.status === "OPEN";
      const isNowOpen = res.data.status === "OPEN";
      const openDelta = (isNowOpen ? 1 : 0) - (wasOpen ? 1 : 0);
      const nextOpenCount = Math.max(0, data.openCount + openDelta);
      const filteredOut = statusFilter !== "ALL" && res.data.status !== statusFilter;

      setData((prev) => ({
        ...prev,
        total: filteredOut ? Math.max(0, prev.total - 1) : prev.total,
        openCount: nextOpenCount,
        items: prev.items
          .map((row) => (row.id === item.id ? res.data : row))
          .filter((row) => statusFilter === "ALL" || row.status === statusFilter),
      }));
      if (filteredOut) {
        setExpandedId(null);
      }
      onOpenCountChange(nextOpenCount);
      setNotice(f.savedNotice);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      const res = await adminDeleteFeedbackAction({ feedbackId: target.id });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const nextOpenCount = Math.max(0, data.openCount - (res.data.wasOpen ? 1 : 0));
      setData((prev) => ({
        ...prev,
        total: Math.max(0, prev.total - 1),
        openCount: nextOpenCount,
        items: prev.items.filter((row) => row.id !== target.id),
      }));
      if (expandedId === target.id) {
        setExpandedId(null);
      }
      onOpenCountChange(nextOpenCount);
      setNotice(f.deletedNotice);
      setDeleteTarget(null);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyId(null);
    }
  };

  const getStatusLabel = (status: FeedbackStatus) => {
    switch (status) {
      case "OPEN":
        return f.statusOpen;
      case "IN_REVIEW":
        return f.statusInReview;
      case "RESOLVED":
        return f.statusResolved;
      case "DISMISSED":
        return f.statusDismissed;
    }
  };

  const getStatusBadgeClass = (status: FeedbackStatus) => {
    switch (status) {
      case "OPEN":
        return "bg-acid font-semibold text-acid-ink";
      case "IN_REVIEW":
        return "border border-ink bg-bg font-semibold text-ink";
      case "RESOLVED":
        return "border border-line bg-bg text-ink";
      case "DISMISSED":
        return "border border-line text-ink-muted";
    }
  };

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <section aria-labelledby="admin-feedback-heading">
      {/* Header + Filters */}
      <div className="border-b border-line bg-surface px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2
              id="admin-feedback-heading"
              className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
            >
              {f.adminTitle}
            </h2>
            <p className="mt-1 font-serif text-[1rem] italic text-ink-muted">
              {f.adminDescription}
            </p>
          </div>
          <span className="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ink-muted">
            {f.paginationSummary(page, totalPages, data.total)}
          </span>
        </div>

        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {/* Status filter pills */}
            <div className="flex flex-wrap border border-line bg-bg">
              {(["ALL", ...FEEDBACK_STATUSES] as const).map((status) => {
                const isActive = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={isActive}
                    disabled={loading}
                    onClick={() => handleFilterChange(status, typeFilter)}
                    className={`cursor-pointer border-r border-line px-2.5 py-1.5 font-mono text-[0.66rem] uppercase tracking-[0.06em] transition-colors last:border-r-0 ${
                      isActive
                        ? "bg-acid font-semibold text-acid-ink"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {status === "ALL" ? f.filterStatusAll : getStatusLabel(status)}
                  </button>
                );
              })}
            </div>

            {/* Type filter pills */}
            <div className="flex border border-line bg-bg">
              {(
                [
                  { value: "ALL" as const, label: f.filterTypeAll },
                  { value: "SUGGESTION" as const, label: f.filterTypeSuggestions },
                  { value: "BUG" as const, label: f.filterTypeBugs },
                ] as const
              ).map((opt) => {
                const isActive = typeFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isActive}
                    disabled={loading}
                    onClick={() => handleFilterChange(statusFilter, opt.value)}
                    className={`cursor-pointer border-r border-line px-2.5 py-1.5 font-mono text-[0.66rem] uppercase tracking-[0.06em] transition-colors last:border-r-0 ${
                      isActive ? "bg-ink font-semibold text-bg" : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={f.searchPlaceholder}
              className="w-full min-w-[200px] border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted/70 focus:border-acid focus:outline-none sm:w-64"
            />
            <HairlineButton type="submit" size="sm" disabled={loading}>
              {loading ? dict.common.searching : dict.common.search}
            </HairlineButton>
          </form>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="border-b border-line-strong bg-surface px-5 py-3 font-mono text-xs text-ink sm:px-6"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          className="border-b border-acid bg-surface px-5 py-3 font-mono text-xs text-ink sm:px-6"
        >
          {notice}
        </p>
      ) : null}

      {data.items.length === 0 ? (
        <EmptyState title={f.emptyTitle} description={f.emptyDescription} />
      ) : (
        <ul>
          {data.items.map((item) => {
            const isOpen = item.status === "OPEN";
            const isExpanded = expandedId === item.id;
            const isBusy = busyId === item.id;

            return (
              <li
                key={item.id}
                className={`border-b border-line border-l-4 px-4 py-4 transition-colors sm:px-6 ${
                  isOpen ? "border-l-acid bg-surface" : "border-l-transparent bg-bg"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[0.64rem] uppercase tracking-[0.06em]">
                      <span
                        className={
                          item.type === "BUG"
                            ? "border border-ink bg-bg px-1.5 py-0.5 font-semibold text-ink"
                            : "border border-line bg-bg px-1.5 py-0.5 text-ink"
                        }
                      >
                        {item.type === "BUG"
                          ? dict.notifications.tagFeedbackBug
                          : dict.notifications.tagFeedbackSuggestion}
                      </span>
                      <span className={`px-1.5 py-0.5 ${getStatusBadgeClass(item.status)}`}>
                        {getStatusLabel(item.status)}
                      </span>
                      <span suppressHydrationWarning className="text-ink-muted">
                        {formatDateTime(item.createdAt)}
                      </span>
                      {item.appVersion ? (
                        <span className="text-ink-muted">v{item.appVersion}</span>
                      ) : null}
                      {item.deviceLabel ? (
                        <span className="text-ink-muted">{item.deviceLabel}</span>
                      ) : null}
                    </div>

                    <h3 className="mt-2 font-display text-lg font-extrabold leading-snug tracking-[-0.02em] text-ink">
                      {item.title}
                    </h3>

                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                      {item.message}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <UserAvatar
                        avatarPath={item.authorAvatarPath}
                        username={item.authorUsername}
                        displayName={item.authorDisplayName}
                        size="sm"
                      />
                      <span className="font-mono text-[0.68rem]">
                        {f.authorPrefix}{" "}
                        <Link
                          href={`/u/${encodeURIComponent(item.authorUsername)}`}
                          className="text-ink underline decoration-line underline-offset-2 hover:decoration-acid"
                        >
                          @{item.authorUsername}
                        </Link>
                      </span>
                      {item.resolvedByUsername ? (
                        <span className="font-mono text-[0.66rem] text-ink-muted">
                          · {f.resolvedBy(item.resolvedByUsername)}
                        </span>
                      ) : null}
                    </div>

                    {!isExpanded && item.adminNote ? (
                      <div className="mt-2.5 border-l-2 border-acid bg-bg px-3 py-2">
                        <div className="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-ink-muted">
                          {f.adminNoteLabel}
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">
                          {item.adminNote}
                        </p>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <HairlineButton
                      size="sm"
                      variant={isExpanded ? "inverted" : isOpen ? "acid" : "default"}
                      onClick={() => openEditor(item)}
                    >
                      {isExpanded ? dict.common.close : f.manageAction}
                    </HairlineButton>
                    <HairlineButton
                      size="sm"
                      disabled={isBusy}
                      onClick={() => setDeleteTarget(item)}
                    >
                      {f.deleteAction}
                    </HairlineButton>
                  </div>
                </div>

                {isExpanded ? (
                  <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
                        {f.statusLabel}
                      </span>
                      <div className="flex flex-wrap border border-line bg-bg">
                        {FEEDBACK_STATUSES.map((st) => {
                          const selected = statusDraft === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setStatusDraft(st)}
                              className={`cursor-pointer border-r border-line px-3 py-1.5 font-mono text-[0.68rem] uppercase tracking-[0.06em] transition-colors last:border-r-0 ${
                                selected
                                  ? "bg-acid font-semibold text-acid-ink"
                                  : "text-ink-muted hover:text-ink"
                              }`}
                            >
                              {getStatusLabel(st)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`${formId}-note-${item.id}`}
                        className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                      >
                        {f.adminNoteLabel}
                      </label>
                      <textarea
                        id={`${formId}-note-${item.id}`}
                        rows={3}
                        maxLength={2000}
                        value={noteDraft}
                        onChange={(event) => setNoteDraft(event.target.value)}
                        placeholder={f.adminNotePlaceholder}
                        className="resize-y border border-line bg-bg px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted/70 focus:border-acid focus:outline-none"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <HairlineButton
                        size="sm"
                        disabled={isBusy}
                        onClick={() => setExpandedId(null)}
                      >
                        {dict.common.close}
                      </HairlineButton>
                      <HairlineButton
                        size="sm"
                        variant="acid"
                        disabled={isBusy}
                        onClick={() => void handleSaveItem(item)}
                      >
                        {isBusy ? f.savingChanges : f.saveChanges}
                      </HairlineButton>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-between border-t border-line bg-surface px-4 py-3 sm:px-6">
          <HairlineButton
            size="sm"
            disabled={loading || page <= 1}
            onClick={() =>
              void fetchList({ status: statusFilter, type: typeFilter, query, page: page - 1 })
            }
          >
            {f.prevPage}
          </HairlineButton>
          <span className="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
            {f.paginationSummary(page, totalPages, data.total)}
          </span>
          <HairlineButton
            size="sm"
            disabled={loading || page >= totalPages}
            onClick={() =>
              void fetchList({ status: statusFilter, type: typeFilter, query, page: page + 1 })
            }
          >
            {f.nextPage}
          </HairlineButton>
        </div>
      ) : null}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={f.deleteConfirmTitle}
        message={deleteTarget ? f.deleteConfirmMessage(deleteTarget.title) : ""}
        confirmLabel={f.deleteAction}
        busy={Boolean(busyId)}
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </section>
  );
}
