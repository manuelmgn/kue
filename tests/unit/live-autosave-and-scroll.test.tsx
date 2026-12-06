// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LineupEntryDTO } from "@/components/features/types";
import { I18nProvider } from "@/i18n/context";

const mockUpdateEntryScheduleAction = vi.fn();

vi.mock("@/actions/entry-actions", () => ({
  getEntryDetailAction: vi.fn(async () => null),
  saveEntryPreNotesAction: vi.fn(),
  updateEntryScheduleAction: (...args: unknown[]) => mockUpdateEntryScheduleAction(...args),
  adminUpdateEntryArtistsAction: vi.fn(),
}));

vi.mock("@/actions/artist-actions", () => ({
  saveArtistNotesAction: vi.fn(),
  saveAlbumCustomUrlAction: vi.fn(),
  toggleAlbumPinAction: vi.fn(),
}));

import { ArtistDrawer } from "@/components/features/ArtistDrawer";
import { LineupIndex } from "@/components/features/LineupIndex";

const pastEntry: LineupEntryDTO = {
  id: "entry-live-1",
  festivalId: "ed-past-1",
  billingName: "Four Tet",
  subtitle: null,
  day: "Viernes",
  stage: "Main",
  setTime: "23:00",
  status: "RATED",
  preRating: 4,
  preNotes: "Muchísimas ganas",
  liveRating: null,
  liveNotes: "",
  isFestivalPast: true,
  artists: [
    {
      id: "artist-1",
      name: "Four Tet",
      country: "GB",
      imagePath: null,
      rating: 4,
      notes: "",
      syncStatus: "SYNCED",
    },
  ],
};

describe("ArtistDrawer live review autosave", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders no manual save button and autosaves live rating immediately", async () => {
    mockUpdateEntryScheduleAction.mockResolvedValueOnce({
      ok: true,
      data: {
        id: pastEntry.id,
        day: pastEntry.day,
        stage: pastEntry.stage,
        setTime: pastEntry.setTime,
        liveRating: 5,
        liveNotes: "",
      },
    });
    const onEntryUpdated = vi.fn();

    render(
      <I18nProvider initialLocale="es-ES">
        <ArtistDrawer
          mode="inline"
          entry={pastEntry}
          isPastFestival
          isInMyFestivals
          onClose={vi.fn()}
          onRateArtist={vi.fn()}
          onNotesSaved={vi.fn()}
          onRateEntry={vi.fn()}
          onStatusEntry={vi.fn()}
          onPreNotesSaved={vi.fn()}
          onEntryUpdated={onEntryUpdated}
        />
      </I18nProvider>,
    );

    expect(screen.queryByRole("button", { name: /Guardar pase/i })).not.toBeInTheDocument();

    const rate5Buttons = screen.getAllByRole("button", { name: "Puntuar 5 de 5" });
    const liveRate5Button = rate5Buttons[0];
    if (!liveRate5Button) throw new Error("Expected live rating button");
    fireEvent.click(liveRate5Button);

    await waitFor(() => {
      expect(mockUpdateEntryScheduleAction).toHaveBeenCalledWith({
        entryId: "entry-live-1",
        liveRating: 5,
        liveNotes: "",
      });
    });

    expect(onEntryUpdated).toHaveBeenCalledWith("entry-live-1", {
      day: "Viernes",
      stage: "Main",
      setTime: "23:00",
      liveRating: 5,
      liveNotes: "",
    });
  });

  it("autosaves live notes on blur and avoids duplicate saves when unchanged", async () => {
    mockUpdateEntryScheduleAction.mockResolvedValue({
      ok: true,
      data: {
        id: pastEntry.id,
        day: pastEntry.day,
        stage: pastEntry.stage,
        setTime: pastEntry.setTime,
        liveRating: null,
        liveNotes: "Directo increíble",
      },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <ArtistDrawer
          mode="inline"
          entry={pastEntry}
          isPastFestival
          isInMyFestivals
          onClose={vi.fn()}
          onRateArtist={vi.fn()}
          onNotesSaved={vi.fn()}
          onRateEntry={vi.fn()}
          onStatusEntry={vi.fn()}
          onPreNotesSaved={vi.fn()}
          onEntryUpdated={vi.fn()}
        />
      </I18nProvider>,
    );

    const liveNotesInput = screen.getByLabelText("Comentario de directo");
    fireEvent.change(liveNotesInput, { target: { value: "Directo increíble" } });
    fireEvent.blur(liveNotesInput);

    await waitFor(() => {
      expect(mockUpdateEntryScheduleAction).toHaveBeenCalledTimes(1);
      expect(mockUpdateEntryScheduleAction).toHaveBeenCalledWith({
        entryId: "entry-live-1",
        liveRating: null,
        liveNotes: "Directo increíble",
      });
    });

    fireEvent.blur(liveNotesInput);
    expect(mockUpdateEntryScheduleAction).toHaveBeenCalledTimes(1);
  });
});

describe("LineupIndex scroll stability", () => {
  it("does not scrollIntoView on mount or quick-rate, only on keyboard navigation", () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    const baseArtist = pastEntry.artists[0];
    if (!baseArtist) throw new Error("Expected base artist");
    const entries: LineupEntryDTO[] = [
      pastEntry,
      {
        ...pastEntry,
        id: "entry-live-2",
        billingName: "Floating Points",
        artists: [{ ...baseArtist, id: "artist-2", name: "Floating Points" }],
      },
    ];
    const onFocusIndex = vi.fn();
    const onQuickRate = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLocale="es-ES">
        <LineupIndex
          entries={entries}
          focusedIndex={0}
          keyboardFocusSeq={0}
          isPastFestival
          canRateEntry
          onFocusIndex={onFocusIndex}
          onSelectEntry={vi.fn()}
          onQuickRate={onQuickRate}
        />
      </I18nProvider>,
    );

    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    const rate4Buttons = screen.getAllByRole("button", { name: "Puntuar 4 de 5" });
    const secondRowRate4 = rate4Buttons[1];
    if (!secondRowRate4) throw new Error("Expected second row rating button");
    fireEvent.click(secondRowRate4);

    expect(onFocusIndex).toHaveBeenCalledWith(1);
    expect(onQuickRate).toHaveBeenCalledWith("entry-live-2", 4);
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    // Mouse focus change without keyboardFocusSeq increment should still not scroll
    rerender(
      <I18nProvider initialLocale="es-ES">
        <LineupIndex
          entries={entries}
          focusedIndex={1}
          keyboardFocusSeq={0}
          isPastFestival
          canRateEntry
          onFocusIndex={onFocusIndex}
          onSelectEntry={vi.fn()}
          onQuickRate={onQuickRate}
        />
      </I18nProvider>,
    );
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    // Keyboard navigation increments keyboardFocusSeq -> scrolls row into view
    rerender(
      <I18nProvider initialLocale="es-ES">
        <LineupIndex
          entries={entries}
          focusedIndex={1}
          keyboardFocusSeq={1}
          isPastFestival
          canRateEntry
          onFocusIndex={onFocusIndex}
          onSelectEntry={vi.fn()}
          onQuickRate={onQuickRate}
        />
      </I18nProvider>,
    );
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
  });
});
