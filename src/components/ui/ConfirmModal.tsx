"use client";

import { HairlineButton } from "@/components/ui/HairlineButton";
import { Modal } from "@/components/ui/Modal";
import { useI18n } from "@/i18n/context";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Accessible confirmation dialog built on `<Modal>`, replacing native `window.confirm()`
 * which behaves inconsistently in installed iOS/Android PWAs.
 */
export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = true,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  const { dict } = useI18n();

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm leading-relaxed text-ink">{message}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <HairlineButton type="button" size="sm" disabled={busy} onClick={onClose}>
          {cancelLabel ?? dict.admin.cancelEdit}
        </HairlineButton>
        <HairlineButton
          type="button"
          variant={destructive ? "default" : "acid"}
          size="sm"
          disabled={busy}
          onClick={onConfirm}
          className={
            destructive
              ? "border-danger/60 text-danger hover:border-danger hover:bg-danger hover:text-bg"
              : ""
          }
        >
          {confirmLabel}
        </HairlineButton>
      </div>
    </Modal>
  );
}
