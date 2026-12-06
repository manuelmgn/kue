// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { RatingControl } from "@/components/ui/RatingControl";
import { I18nProvider } from "@/i18n/context";

function renderWithI18n(children: ReactNode) {
  return render(<I18nProvider initialLocale="es-ES">{children}</I18nProvider>);
}

describe("RatingControl", () => {
  it("renders five rating buttons and marks only the active value as pressed", () => {
    renderWithI18n(<RatingControl value={4} onRate={vi.fn()} />);

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(5);
    for (const [index, button] of buttons.entries()) {
      const step = index + 1;
      expect(button).toHaveTextContent(String(step));
      expect(button).toHaveAttribute("aria-pressed", step === 4 ? "true" : "false");
    }
  });

  it("renders no pressed button when value is null", () => {
    renderWithI18n(<RatingControl value={null} onRate={vi.fn()} />);

    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("calls onRate with the clicked step", () => {
    const onRate = vi.fn();
    renderWithI18n(<RatingControl value={null} onRate={onRate} />);

    fireEvent.click(screen.getByRole("button", { name: /3/ }));
    expect(onRate).toHaveBeenCalledTimes(1);
    expect(onRate).toHaveBeenCalledWith(3);
  });

  it("clears the rating by calling onRate(null) when the active step is clicked again", () => {
    const onRate = vi.fn();
    renderWithI18n(<RatingControl value={3} onRate={onRate} />);

    fireEvent.click(screen.getByRole("button", { name: /3/ }));
    expect(onRate).toHaveBeenCalledTimes(1);
    expect(onRate).toHaveBeenCalledWith(null);
  });

  it("omits the discard button when onDiscard is not provided", () => {
    renderWithI18n(<RatingControl value={2} onRate={vi.fn()} />);

    expect(screen.getAllByRole("button")).toHaveLength(5);
    expect(screen.queryByText("✕")).toBeNull();
  });

  it("shows the discard button and calls onDiscard when clicked", () => {
    const onDiscard = vi.fn();
    renderWithI18n(<RatingControl value={null} onRate={vi.fn()} onDiscard={onDiscard} />);

    const discard = screen.getByText("✕");
    expect(discard).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(discard);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it("reflects isDiscarded on the discard button", () => {
    renderWithI18n(
      <RatingControl value={null} onRate={vi.fn()} onDiscard={vi.fn()} isDiscarded={true} />,
    );

    expect(screen.getByText("✕")).toHaveAttribute("aria-pressed", "true");
  });
});
