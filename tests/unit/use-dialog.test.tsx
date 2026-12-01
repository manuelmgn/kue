// @vitest-environment jsdom

import { fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { useDialog } from "@/components/ui/useDialog";

function Harness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useDialog(open, onClose);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      <dialog ref={ref}>content</dialog>
    </>
  );
}

function getDialog(container: HTMLElement): HTMLDialogElement {
  const dialog = container.querySelector("dialog");
  if (!(dialog instanceof HTMLDialogElement)) {
    throw new Error("dialog not found");
  }
  return dialog;
}

describe("useDialog", () => {
  it("opens the dialog as a modal when open becomes true", () => {
    const { container, getByRole } = render(<Harness onClose={vi.fn()} />);
    const dialog = getDialog(container);

    expect(dialog.open).toBe(false);
    fireEvent.click(getByRole("button", { name: "open" }));
    expect(dialog.open).toBe(true);
  });

  it("calls onClose and resets returnValue when the dialog closes", () => {
    const onClose = vi.fn();
    const { container, getByRole } = render(<Harness onClose={onClose} />);
    const dialog = getDialog(container);

    fireEvent.click(getByRole("button", { name: "open" }));
    expect(dialog.open).toBe(true);

    dialog.returnValue = "confirm";
    dialog.close();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog.returnValue).toBe("");
  });

  it("closes the dialog on a pointer outside the backdrop area (fallback path)", () => {
    const onClose = vi.fn();
    const { container, getByRole } = render(<Harness onClose={onClose} />);
    const dialog = getDialog(container);

    fireEvent.click(getByRole("button", { name: "open" }));
    expect(dialog.open).toBe(true);

    // jsdom reports an all-zero rect, so any positive coordinate counts as outside.
    const outside = { clientX: 100, clientY: 100 };
    dialog.dispatchEvent(new MouseEvent("pointerdown", { ...outside, bubbles: true }));
    dialog.dispatchEvent(new MouseEvent("pointerup", { ...outside, bubbles: true }));

    expect(dialog.open).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close when the pointer is inside the dialog bounds", () => {
    const onClose = vi.fn();
    const { container, getByRole } = render(<Harness onClose={onClose} />);
    const dialog = getDialog(container);

    fireEvent.click(getByRole("button", { name: "open" }));
    // jsdom rect is all zeros: clientX=0, clientY=0 is inside.
    const inside = { clientX: 0, clientY: 0 };
    dialog.dispatchEvent(new MouseEvent("pointerdown", { ...inside, bubbles: true }));
    dialog.dispatchEvent(new MouseEvent("pointerup", { ...inside, bubbles: true }));

    expect(dialog.open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});
