// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  FestivalArchiveItemDTO,
  HomeEntryItemDTO,
  LineupEntryDTO,
} from "@/components/features/types";
import { festivalEntryPath } from "@/domain/festival-routes";
import { I18nProvider } from "@/i18n/context";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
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
}));

vi.mock("@/actions/entry-actions", () => ({
  setEntryPreRatingAction: vi.fn(),
  setEntryStatusAction: vi.fn(),
  saveEntryPreNotesAction: vi.fn(),
  updateEntryScheduleAction: vi.fn(),
  adminUpdateEntryArtistsAction: vi.fn(),
  getEntryDetailAction: vi.fn(async () => null),
}));

vi.mock("@/components/features/ArtistDrawer", () => ({
  ArtistDrawer: ({
    entry,
    mode,
    onClose,
  }: {
    entry: LineupEntryDTO | null;
    mode?: "drawer" | "inline";
    onClose: () => void;
  }) =>
    entry ? (
      <div data-testid="mock-artist-drawer" data-mode={mode ?? "drawer"}>
        <span>{entry.billingName}</span>
        <button type="button" onClick={onClose}>
          Close drawer
        </button>
      </div>
    ) : null,
}));

import { FestivalHomeView } from "@/components/features/FestivalHomeView";
import { HomeView } from "@/components/features/HomeView";
import { LineupWorkspace } from "@/components/features/LineupWorkspace";

const festival: FestivalArchiveItemDTO = {
  id: "ed-1",
  festivalId: "fest-1",
  brandSlug: "son-do-camino",
  slug: "son-do-camino-2026",
  name: "O Son do Camiño",
  year: 2026,
  location: "Santiago de Compostela",
  startDate: "2026-06-18",
  endDate: "2026-06-20",
  entriesCount: 2,
};

const upNextEntry: HomeEntryItemDTO = {
  entryId: "entry-up-next",
  festivalId: "ed-1",
  billingName: "Bad Gyal",
  subtitle: null,
  day: "Jueves",
  stage: "Principal",
  setTime: "22:00",
  isCollaboration: false,
  preRating: null,
  status: "LISTENING",
  preNotes: "",
  liveRating: null,
  liveNotes: "",
  imagePath: null,
  artists: [
    {
      id: "artist-1",
      name: "Bad Gyal",
      country: "ES",
      imagePath: null,
      rating: null,
      notes: "",
      syncStatus: "SYNCED",
    },
  ],
  festivalSlug: "son-do-camino-2026",
  festivalBrandSlug: "son-do-camino",
  festivalName: "O Son do Camiño",
  festivalYear: 2026,
};

const ratedEntry: HomeEntryItemDTO = {
  entryId: "entry-rated",
  festivalId: "ed-1",
  billingName: "Rosalía",
  subtitle: "Live",
  day: "Viernes",
  stage: "Principal",
  setTime: "23:30",
  isCollaboration: false,
  preRating: 5,
  status: "RATED",
  preNotes: "Imperdible",
  liveRating: null,
  liveNotes: "",
  imagePath: null,
  artists: [
    {
      id: "artist-2",
      name: "Rosalía",
      country: "ES",
      imagePath: null,
      rating: 5,
      notes: "",
      syncStatus: "SYNCED",
    },
  ],
  festivalSlug: "son-do-camino-2026",
  festivalBrandSlug: "son-do-camino",
  festivalName: "O Son do Camiño",
  festivalYear: 2026,
};

const lineupEntries: LineupEntryDTO[] = [
  {
    id: "entry-up-next",
    festivalId: "ed-1",
    billingName: "Bad Gyal",
    subtitle: null,
    day: "Jueves",
    stage: "Principal",
    setTime: "22:00",
    status: "LISTENING",
    preRating: null,
    preNotes: "",
    liveRating: null,
    liveNotes: "",
    artists: upNextEntry.artists,
  },
];

describe("Unified entry drawer behavior", () => {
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

  it("builds direct deep-link URLs via festivalEntryPath", () => {
    expect(festivalEntryPath({ brandSlug: "son-do-camino", year: 2026 }, "entry-123")).toBe(
      "/festivals/son-do-camino/2026/cartel?entry=entry-123",
    );
  });

  it("opens ArtistDrawer directly from FestivalHomeView without search links", async () => {
    render(
      <I18nProvider initialLocale="es-ES">
        <FestivalHomeView
          festival={festival}
          isInMyFestivals
          isUpcoming
          daysUntil={12}
          upNextEntries={[upNextEntry]}
          upNextTotal={1}
          recentlyRatedEntries={[ratedEntry]}
        />
      </I18nProvider>,
    );

    expect(screen.queryByTestId("mock-artist-drawer")).not.toBeInTheDocument();
    expect(screen.queryByText("Inicio del festival")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ver cartel/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Compartir/i })).not.toBeInTheDocument();

    // Social links are collapsed inside "Redes" dropdown
    expect(screen.queryByRole("menuitem", { name: /Instagram/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Redes/i }));
    expect(screen.getByRole("menuitem", { name: /Instagram/i })).toBeInTheDocument();

    // Options menu (⋮) contains Share + Remove from my festivals + Offline preparation
    fireEvent.click(screen.getByRole("button", { name: "Más opciones" }));
    expect(screen.queryByRole("menuitem", { name: /Instagram/i })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Compartir/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Quitar de mis festivales/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Preparar sin conexión/i })).toBeInTheDocument();

    const linksWithSearch = document.querySelectorAll('a[href*="/cartel?q="]');
    expect(linksWithSearch.length).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: /Bad Gyal/i }));
    await waitFor(() => {
      expect(screen.getByTestId("mock-artist-drawer")).toHaveTextContent("Bad Gyal");
    });

    fireEvent.click(screen.getByRole("button", { name: "Close drawer" }));
    expect(screen.queryByTestId("mock-artist-drawer")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Rosalía/i }));
    await waitFor(() => {
      expect(screen.getByTestId("mock-artist-drawer")).toHaveTextContent("Rosalía");
    });
  });

  it("opens ArtistDrawer directly from global HomeView", async () => {
    render(
      <I18nProvider initialLocale="es-ES">
        <HomeView
          currentUsername="alice"
          upcomingFestivals={[{ ...festival, daysUntil: 12 }]}
          upNextEntries={[upNextEntry]}
          upNextTotal={1}
          recentlyRatedEntries={[ratedEntry]}
          friendsPosts={[]}
        />
      </I18nProvider>,
    );

    expect(screen.getByRole("link", { name: /Próximos festivales/i })).toHaveAttribute(
      "href",
      "/festivals",
    );
    expect(screen.getByRole("link", { name: /Feed social/i })).toHaveAttribute("href", "/social");
    expect(screen.getByRole("link", { name: /Últimos valorados/i })).toHaveAttribute(
      "href",
      "/u/alice#posts",
    );
    expect(screen.queryByText(/Más cercano/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Entrar/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Bad Gyal/i }));
    await waitFor(() => {
      expect(screen.getByTestId("mock-artist-drawer")).toHaveTextContent("Bad Gyal");
    });
  });

  it("opens ArtistDrawer directly in LineupWorkspace when initialEntryId is provided", async () => {
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    render(
      <I18nProvider initialLocale="es-ES">
        <LineupWorkspace
          festival={festival}
          initialEntries={lineupEntries}
          initialQuery=""
          initialStatus="ALL"
          initialRating="ALL"
          initialView="grid"
          initialEntryId="entry-up-next"
        />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("mock-artist-drawer")).toHaveTextContent("Bad Gyal");
    });

    fireEvent.click(screen.getByRole("button", { name: "Close drawer" }));
    expect(screen.queryByTestId("mock-artist-drawer")).not.toBeInTheDocument();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/festivals/son-do-camino/2026/cartel");
  });
});
