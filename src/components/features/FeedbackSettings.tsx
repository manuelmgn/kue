"use client";

import { useId, useState } from "react";
import { submitFeedbackAction } from "@/actions/settings-actions";
import type { UserFeedbackItemDTO } from "@/components/features/types";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { StatusBanner } from "@/components/ui/StatusBanner";
import { formatShortDateTime } from "@/domain/date-format";
import type { FeedbackStatus, FeedbackType } from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

interface FeedbackSettingsProps {
  initialItems: UserFeedbackItemDTO[];
}

export function FeedbackSettings({ initialItems }: FeedbackSettingsProps) {
  const { dict } = useI18n();
  const formId = useId();
  const f = dict.feedback;

  const [items, setItems] = useState<UserFeedbackItemDTO[]>(initialItems);
  const [type, setType] = useState<FeedbackType>("SUGGESTION");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await submitFeedbackAction({
        type,
        title,
        message,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setItems((prev) => [res.data, ...prev]);
      setTitle("");
      setMessage("");
      setNotice(f.submittedNotice);
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="feedback"
      aria-labelledby="settings-feedback-heading"
      className="flex flex-col gap-4 border-t border-line pt-8"
    >
      <div>
        <h2
          id="settings-feedback-heading"
          className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
        >
          {f.sectionTitle}
        </h2>
        <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">{f.sectionDescription}</p>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4 border border-line bg-surface p-4 sm:p-5"
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
            {f.typeLabel}
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(
              [
                {
                  value: "SUGGESTION" as const,
                  label: f.typeSuggestion,
                  hint: f.typeSuggestionHint,
                },
                {
                  value: "BUG" as const,
                  label: f.typeBug,
                  hint: f.typeBugHint,
                },
              ] as const
            ).map((option) => {
              const isActive = type === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setType(option.value)}
                  className={`flex cursor-pointer flex-col gap-1 border p-3.5 text-left transition-colors ${
                    isActive
                      ? "border-acid bg-acid text-acid-ink"
                      : "border-line bg-bg text-ink hover:border-ink"
                  }`}
                >
                  <span className="font-display text-base font-extrabold leading-tight">
                    {option.label}
                  </span>
                  <span
                    className={`font-serif text-[0.94rem] italic ${
                      isActive ? "text-acid-ink/85" : "text-ink-muted"
                    }`}
                  >
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${formId}-title`}
            className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
          >
            {f.titleLabel}
          </label>
          <input
            id={`${formId}-title`}
            type="text"
            required
            minLength={3}
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={type === "BUG" ? f.titlePlaceholderBug : f.titlePlaceholderSuggestion}
            className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted/70 focus:border-acid focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${formId}-message`}
              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
            >
              {f.messageLabel}
            </label>
            <span className="font-mono text-[0.62rem] text-ink-muted">{message.length}/4000</span>
          </div>
          <textarea
            id={`${formId}-message`}
            required
            minLength={10}
            maxLength={4000}
            rows={4}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={type === "BUG" ? f.messagePlaceholderBug : f.messagePlaceholderSuggestion}
            className="resize-y border border-line bg-bg px-3 py-2 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted/70 focus:border-acid focus:outline-none"
          />
        </div>

        {error ? (
          <p
            role="alert"
            className="border border-line-strong bg-bg px-3 py-2 font-mono text-xs text-ink"
          >
            {error}
          </p>
        ) : null}

        <div className="flex justify-end">
          <HairlineButton type="submit" variant="acid" size="sm" disabled={submitting}>
            {submitting ? f.submitting : f.submitAction}
          </HairlineButton>
        </div>
      </form>

      {notice ? <StatusBanner>{notice}</StatusBanner> : null}

      {items.length > 0 ? (
        <div className="border border-line bg-surface">
          <div className="border-b border-line bg-bg px-4 py-2.5 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted sm:px-5">
            {f.recentTitle(items.length)}
          </div>
          <ul>
            {items.map((item) => (
              <li
                key={item.id}
                className="border-b border-line px-4 py-3.5 last:border-b-0 sm:px-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.64rem] uppercase tracking-[0.06em]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="border border-line bg-bg px-1.5 py-0.5 text-ink">
                      {item.type === "BUG"
                        ? dict.notifications.tagFeedbackBug
                        : dict.notifications.tagFeedbackSuggestion}
                    </span>
                    <span className={`px-1.5 py-0.5 ${getStatusBadgeClass(item.status)}`}>
                      {getStatusLabel(item.status)}
                    </span>
                  </div>
                  <span suppressHydrationWarning className="text-ink-muted">
                    {formatShortDateTime(item.createdAt)}
                  </span>
                </div>

                <div className="mt-1.5 font-display text-base font-extrabold leading-snug text-ink">
                  {item.title}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-muted">
                  {item.message}
                </p>

                {item.adminNote ? (
                  <div className="mt-2.5 border-l-2 border-acid bg-bg px-3 py-2">
                    <div className="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-ink-muted">
                      {f.adminNoteLabel}
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{item.adminNote}</p>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
