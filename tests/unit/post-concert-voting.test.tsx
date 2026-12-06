// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  FestivalArchiveItemDTO,
  HomeEntryItemDTO,
  LineupEntryDTO,
} from "@/components/features/types";
import { I18nProvider } from "@/i18n/context";

const mockUpdateEntryScheduleAction = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/actions/festival-actions", () => ({
  addEditionToMyFestivalsAction: vi.fn(),
}));

vi.mock("@/actions/artist-actions", () => ({
  setArtistRatingAction: vi.fn(),
  saveArtistNotesAction: vi.fn(),
  toggleAlbumPinAction: vi.fn(),
  saveAlbumCustomUrlAction: vi.fn(),
}));

vi.mock("@/actions/entry-actions", () => ({
  setEntryPreRatingAction: vi.fn(),
  setEntryStatusAction: vi.fn(),
  saveEntryPreNotesAction: vi.fn(),
  updateEntryScheduleAction: (...args: unknown[]) => mockUpdateEntryScheduleAction(...args),
  adminUpdateEntryArtistsAction: vi.fn(),
  getEntryDetailAction: vi.fn(async () => null),
}));

import { ArtistDrawer } from "@/components/features/ArtistDrawer";
import { FestivalHomeView } from "@/components/features/FestivalHomeView";
import { FestivalModeView } from "@/components/features/FestivalModeView";
import { LineupWorkspace } from "@/components/features/LineupWorkspace";

const pastFestival: FestivalArchiveItemDTO = {
  id: "ed-past",
  festivalId: "fest-1",
  brandSlug: "rewire",
  slug: "rewire-2025",
  name: "Rewire",
  year: 2025,
  location: "The Hague",
  startDate: "2025-04-03",
  endDate: "2025-04-06",
  entriesCount: 3,
};

const entries: LineupEntryDTO[] = [
  {
    id: "e-1",
    festivalId: "ed-past",
    billingName: "Kali Malone",
    subtitle: null,
    day: "Viernes",
    stage: "Korzo",
    setTime: "21:00",
    status: "RATED",
    preRating: 5,
    preNotes: "Imprescindible",
    liveRating: 5,
    liveNotes: "Sonido sobrecogedor",
    isFestivalPast: true,
    artists: [
      {
        id: "a-1",
        name: "Kali Malone",
        country: "US",
        imagePath: null,
        rating: 5,
        notes: "",
        syncStatus: "SYNCED",
      },
    ],
  },
  {
    id: "e-2",
    festivalId: "ed-past",
    billingName: "Tim Hecker",
    subtitle: null,
    day: "Viernes",
    stage: "Paard",
    setTime: "23:00",
    status: "RATED",
    preRating: 4,
    preNotes: "",
    liveRating: null,
    liveNotes: "",
    isFestivalPast: true,
    artists: [
      {
        id: "a-2",
        name: "Tim Hecker",
        country: "CA",
        imagePath: null,
        rating: null,
        notes: "",
        syncStatus: "SYNCED",
      },
    ],
  },
  {
    id: "e-3",
    festivalId: "ed-past",
    billingName: "Filler Act",
    subtitle: null,
    day: "Sábado",
    stage: "Grey Space",
    setTime: "19:00",
    status: "PENDING",
    preRating: 2,
    preNotes: "",
    liveRating: null,
    liveNotes: "",
    isFestivalPast: true,
    artists: [
      {
        id: "a-3",
        name: "Filler Act",
        country: null,
        imagePath: null,
        rating: null,
        notes: "",
        syncStatus: "SYNCED",
      },
    ],
  },
];

describe("Post-concert voting flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  it("shows post-festival triage pills and progress in LineupWorkspace", () => {
    render(
      <I18nProvider initialLocale="es-ES">
        <LineupWorkspace
          festival={pastFestival}
          isInMyFestivals
          isPastFestival
          initialEntries={entries}
          initialQuery=""
          initialStatus="ALL"
          initialRating="ALL"
          initialView="index"
        />
      </I18nProvider>,
    );

    expect(screen.getByText("1 / 3 directos valorados")).toBeInTheDocument();

    // Filter to pre-festival must-sees (preRating >= 4): Kali Malone & Tim Hecker
    fireEvent.click(screen.getByRole("button", { name: "Imprescindibles (2)" }));
    expect(screen.getByText("Kali Malone")).toBeInTheDocument();
    expect(screen.getByText("Tim Hecker")).toBeInTheDocument();
    expect(screen.queryByText("Filler Act")).not.toBeInTheDocument();

    // Filter to unrated live shows: Tim Hecker & Filler Act
    fireEvent.click(screen.getByRole("button", { name: "Por valorar (2)" }));
    expect(screen.queryByText("Kali Malone")).not.toBeInTheDocument();
    expect(screen.getByText("Tim Hecker")).toBeInTheDocument();
    expect(screen.getByText("Filler Act")).toBeInTheDocument();
  });

  it("prioritizes live review above pre-rating, uses textarea, and renders prev/next controls in ArtistDrawer", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();

    render(
      <I18nProvider initialLocale="es-ES">
        <ArtistDrawer
          mode="inline"
          entry={entries[0] ?? null}
          isPastFestival
          isInMyFestivals
          onClose={vi.fn()}
          onPrevEntry={onPrev}
          onNextEntry={onNext}
          hasPrevEntry={false}
          hasNextEntry
          entryPositionLabel="1 / 3"
          onRateArtist={vi.fn()}
          onNotesSaved={vi.fn()}
          onRateEntry={vi.fn()}
          onStatusEntry={vi.fn()}
          onPreNotesSaved={vi.fn()}
          onEntryUpdated={vi.fn()}
        />
      </I18nProvider>,
    );

    // Live review section appears BEFORE pre-festival section in DOM order
    const liveTitle = screen.getByText("VALORACIÓN DEL DIRECTO");
    const preTitle = screen.getByText("GANAS DE VER ESTA ACTUACIÓN");
    expect(
      liveTitle.compareDocumentPosition(preTitle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Pre -> post evolution pill is shown
    expect(screen.getByText("5/5 → 5/5")).toBeInTheDocument();

    // Live notes uses a multiline textarea
    const notesEl = screen.getByLabelText("Comentario de directo");
    expect(notesEl.tagName).toBe("TEXTAREA");

    // Stepper controls work
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actuación anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Siguiente actuación" }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("allows inline live rating directly from Agenda (FestivalModeView) on past festivals", async () => {
    mockUpdateEntryScheduleAction.mockResolvedValueOnce({
      ok: true,
      data: {
        id: "e-2",
        day: "Viernes",
        stage: "Paard",
        setTime: "23:00",
        liveRating: 5,
        liveNotes: "",
      },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <FestivalModeView
          userId="user-1"
          festival={pastFestival}
          entries={entries}
          isPastFestival
          isInMyFestivals
        />
      </I18nProvider>,
    );

    // Tim Hecker is the second visible must-see entry in Agenda
    const rate5Buttons = screen.getAllByRole("button", { name: "Puntuar 5 de 5" });
    const timRate5 = rate5Buttons[1];
    if (!timRate5) throw new Error("Expected Tim Hecker 5/5 button");
    fireEvent.click(timRate5);

    await waitFor(() => {
      expect(mockUpdateEntryScheduleAction).toHaveBeenCalledWith({
        entryId: "e-2",
        liveRating: 5,
      });
    });
  });

  it("links past FestivalHomeView CTA directly to index live-rating view and shows pre -> post evolution", () => {
    const ratedLiveHomeEntry: HomeEntryItemDTO = {
      entryId: "e-1",
      festivalId: "ed-past",
      billingName: "Kali Malone",
      subtitle: null,
      day: "Viernes",
      stage: "Korzo",
      setTime: "21:00",
      isCollaboration: false,
      preRating: 4,
      status: "RATED",
      preNotes: "",
      liveRating: 5,
      liveNotes: "Sonido sobrecogedor",
      imagePath: null,
      artists: entries[0]?.artists ?? [],
      festivalSlug: "rewire-2025",
      festivalBrandSlug: "rewire",
      festivalName: "Rewire",
      festivalYear: 2025,
    };

    render(
      <I18nProvider initialLocale="es-ES">
        <FestivalHomeView
          festival={pastFestival}
          isInMyFestivals
          isUpcoming={false}
          daysUntil={null}
          upNextEntries={[]}
          upNextTotal={0}
          recentlyRatedEntries={[ratedLiveHomeEntry]}
        />
      </I18nProvider>,
    );

    const cta = screen.getByRole("link", { name: "Valorar directos →" });
    expect(cta).toHaveAttribute("href", "/festivals/rewire/2025/cartel?view=index");
    expect(screen.getByText("4/5")).toBeInTheDocument();
    expect(screen.getByText("5/5")).toBeInTheDocument();
  });
});
