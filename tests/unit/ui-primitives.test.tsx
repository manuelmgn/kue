// @vitest-environment jsdom

import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ExternalMusicLinks } from "@/components/ui/ExternalMusicLinks";
import { FestivalLogo, getFestivalLogoInitial } from "@/components/ui/FestivalLogo";
import {
  AppleMusicShortLabel,
  BandcampShortLabel,
  QobuzShortLabel,
  SpotifyShortLabel,
  YouTubeShortLabel,
} from "@/components/ui/MusicPlatformIcons";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { StatusBanner } from "@/components/ui/StatusBanner";
import { useDebouncedSave } from "@/components/ui/useDebouncedSave";

function DebouncedSaveHarness({
  resetKey,
  initialValue,
  onSave,
}: {
  resetKey: string | null;
  initialValue: string;
  onSave: (value: string) => Promise<"saved" | "queued" | "error">;
}) {
  const { draft, saveState, handleChange, flush } = useDebouncedSave({
    resetKey,
    initialValue,
    onSave,
    delayMs: 200,
  });

  return (
    <div>
      <input
        aria-label="Draft"
        value={draft}
        onChange={(event) => handleChange(event.target.value)}
        onBlur={() => void flush()}
      />
      <span data-testid="save-state">{saveState}</span>
    </div>
  );
}

describe("shared UI primitives", () => {
  it("highlights ScoreBadge in acid tone for ratings >= 4", () => {
    const { rerender } = render(<ScoreBadge rating={5} />);
    const highBadge = screen.getByText("5/5");
    expect(highBadge.className).toContain("bg-acid");

    rerender(<ScoreBadge rating={2} />);
    const lowBadge = screen.getByText("2/5");
    expect(lowBadge.className).not.toContain("bg-acid");

    rerender(<ScoreBadge rating={null} />);
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("renders all five external music platform links", () => {
    render(<ExternalMusicLinks query="Mabe Fratti" />);
    expect(screen.getByRole("link", { name: "Apple Music ↗" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Spotify ↗" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Qobuz ↗" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "YouTube ↗" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "YouTube Live ↗" })).toHaveAttribute(
      "target",
      "_blank",
    );
  });

  it("renders AppleMusicShortLabel with an inline SVG icon and M text", () => {
    const { container } = render(<AppleMusicShortLabel />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("M")).toBeInTheDocument();
  });

  it("renders YouTubeShortLabel with only the inline SVG icon", () => {
    const { container } = render(<YouTubeShortLabel />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(container.textContent).toBe("");
  });

  it("renders SpotifyShortLabel with only the inline SVG icon", () => {
    const { container } = render(<SpotifyShortLabel />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(container.textContent).toBe("");
  });

  it("renders QobuzShortLabel and BandcampShortLabel with inline SVG icons", () => {
    const qobuz = render(<QobuzShortLabel />);
    expect(qobuz.container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(qobuz.container.textContent).toBe("");

    const bandcamp = render(<BandcampShortLabel />);
    expect(bandcamp.container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(bandcamp.container.textContent).toBe("");
  });

  it("supports dismissible StatusBanner", () => {
    const onDismiss = vi.fn();
    render(
      <StatusBanner variant="error" onDismiss={onDismiss} dismissLabel="Close">
        Failed to save
      </StatusBanner>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to save");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("debounces saves and flushes immediately on blur via useDebouncedSave", async () => {
    vi.useFakeTimers();
    const onSave = vi.fn().mockResolvedValue("saved");
    render(<DebouncedSaveHarness resetKey="entry-1" initialValue="" onSave={onSave} />);

    const input = screen.getByLabelText("Draft");
    fireEvent.change(input, { target: { value: "Great live energy" } });
    expect(onSave).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(onSave).toHaveBeenCalledWith("Great live energy");
    expect(screen.getByTestId("save-state")).toHaveTextContent("saved");

    fireEvent.change(input, { target: { value: "Updated note" } });
    await act(async () => {
      fireEvent.blur(input);
    });
    expect(onSave).toHaveBeenCalledWith("Updated note");
    vi.useRealTimers();
  });

  it("ignores an older save response that arrives after the latest draft was saved", async () => {
    let resolveFirst!: (value: "saved") => void;
    let resolveSecond!: (value: "saved") => void;
    const onSave = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<"saved">((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<"saved">((resolve) => {
            resolveSecond = resolve;
          }),
      );
    render(<DebouncedSaveHarness resetKey="entry-1" initialValue="" onSave={onSave} />);

    const input = screen.getByLabelText("Draft");
    fireEvent.change(input, { target: { value: "First draft" } });
    fireEvent.blur(input);
    fireEvent.change(input, { target: { value: "Latest draft" } });
    fireEvent.blur(input);
    expect(onSave).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveSecond("saved");
    });
    await act(async () => {
      resolveFirst("saved");
    });
    fireEvent.blur(input);
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("renders a single-letter display monogram in FestivalLogo when no image is uploaded", () => {
    expect(getFestivalLogoInitial("Primavera Sound")).toBe("P");
    expect(getFestivalLogoInitial("O Son do Camiño")).toBe("O");
    expect(getFestivalLogoInitial("Festival Noroeste")).toBe("N");
    expect(getFestivalLogoInitial("FESTIVAL PortAmérica")).toBe("P");
    expect(getFestivalLogoInitial("Festival")).toBe("F");

    const { container } = render(<FestivalLogo logoPath={null} name="Festival Noroeste" />);
    const box = container.firstElementChild;
    expect(box).toHaveTextContent("N");
    expect(box).toHaveClass("font-display");
    expect(container.querySelector("img")).toBeNull();
  });
});
