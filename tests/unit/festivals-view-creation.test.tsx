// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFestivalBrandSchema } from "@/domain/schemas";
import { I18nProvider } from "@/i18n/context";

const mockRefresh = vi.fn();
const mockCreateFestivalAction = vi.fn();
const mockCreateFestivalEditionAction = vi.fn();
const mockAddEditionToMyFestivalsAction = vi.fn();
const mockRemoveEditionFromMyFestivalsAction = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
    push: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("@/actions/festival-actions", () => ({
  createFestivalAction: (...args: unknown[]) => mockCreateFestivalAction(...args),
  createFestivalEditionAction: (...args: unknown[]) => mockCreateFestivalEditionAction(...args),
  addEditionToMyFestivalsAction: (...args: unknown[]) => mockAddEditionToMyFestivalsAction(...args),
  removeEditionFromMyFestivalsAction: (...args: unknown[]) =>
    mockRemoveEditionFromMyFestivalsAction(...args),
}));

import { FestivalsView } from "@/components/features/FestivalsView";

describe("createFestivalBrandSchema", () => {
  it("accepts name and city metadata while rejecting edition-only fields", () => {
    const valid = createFestivalBrandSchema.safeParse({
      name: "  Primavera Sound  ",
      location: "Barcelona",
      locationRegion: "Cataluña",
      locationCountry: "España",
      locationCountryCode: "ES",
      locationLatitude: 41.38879,
      locationLongitude: 2.15899,
      locationPlaceId: "3128760",
      socialLinks: [
        { type: "WEBSITE", url: "https://www.primaverasound.com" },
        { type: "BLUESKY", url: "https://bsky.app/profile/primaverasound.com" },
      ],
    });

    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.name).toBe("Primavera Sound");
      expect(valid.data.location).toBe("Barcelona");
      expect(valid.data.socialLinks).toHaveLength(2);
    }

    expect(
      createFestivalBrandSchema.safeParse({
        name: "Primavera Sound",
        socialLinks: [{ type: "INSTAGRAM", url: "javascript:alert(1)" }],
      }).success,
    ).toBe(false);

    expect(createFestivalBrandSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(
      createFestivalBrandSchema.safeParse({
        name: "Primavera Sound",
        year: 2027,
      }).success,
    ).toBe(false);
    expect(
      createFestivalBrandSchema.safeParse({
        name: "Primavera Sound",
        startDate: "2027-06-03",
      }).success,
    ).toBe(false);
    expect(
      createFestivalBrandSchema.safeParse({
        name: "Primavera Sound",
        lineupSourceUrl: "https://example.com/lineup",
      }).success,
    ).toBe(false);
    expect(
      createFestivalBrandSchema.safeParse({
        name: "Primavera Sound",
        syncIntervalHours: 24,
      }).success,
    ).toBe(false);
  });
});

describe("FestivalsView creation forms separation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("asks only for name and city when creating a festival, and asks for dates, year, link, and sync interval when creating an edition", async () => {
    mockCreateFestivalAction.mockResolvedValue({
      ok: true,
      data: {
        id: "fest_rewire",
        slug: "rewire",
        name: "Rewire",
        location: "La Haya",
        locationProvince: "Gemeente Den Haag",
        locationRegion: "Holanda Meridional",
        locationCountry: "Países Bajos",
        locationCountryCode: "NL",
        locationLatitude: 52.07667,
        locationLongitude: 4.29861,
        locationPlaceId: "2747373",
        logoPath: null,
        socialLinks: [
          { type: "INSTAGRAM", url: "https://www.instagram.com/rewirefestival" },
          { type: "BLUESKY", url: "https://bsky.app/profile/rewirefestival.nl" },
        ],
        editions: [],
      },
    });

    mockCreateFestivalEditionAction.mockResolvedValue({
      ok: true,
      data: {
        id: "ed_rewire_2027",
        festivalId: "fest_rewire",
        brandSlug: "rewire",
        slug: "rewire-2027",
        name: "Rewire",
        year: 2027,
        location: "La Haya",
        initialEntriesCount: 0,
        initialNewArtistsCount: 0,
        initialSyncError: null,
      },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <FestivalsView
          initialFestivals={[]}
          initialCatalog={[]}
          activeFestivalSlug={null}
          todayIso="2026-12-01"
          isAdmin
        />
      </I18nProvider>,
    );

    // Open Create Festival form
    const [createFestivalTrigger] = screen.getAllByRole("button", {
      name: /\+ Crear nuevo festival/i,
    });
    expect(createFestivalTrigger).toBeDefined();
    if (!createFestivalTrigger) return;
    fireEvent.click(createFestivalTrigger);

    // Only Name, City, optional Logo, and optional Social Links are rendered; edition fields are absent
    expect(screen.getByLabelText("Nombre del festival")).toBeInTheDocument();
    expect(screen.getByLabelText("Ciudad del festival")).toBeInTheDocument();
    expect(screen.getByLabelText("Logo del festival (opcional)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ Añadir red social" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Fecha de inicio")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Fecha de fin")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Año del festival")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("URL del cartel (opcional)")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Actualización")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Nombre del festival"), {
      target: { value: "Rewire" },
    });

    // Add two social links: Instagram and Bluesky
    fireEvent.click(screen.getByRole("button", { name: "+ Añadir red social" }));
    fireEvent.change(screen.getByLabelText("Tipo de red social 1"), {
      target: { value: "INSTAGRAM" },
    });
    fireEvent.change(screen.getByLabelText("Enlace de la red social 1"), {
      target: { value: "https://www.instagram.com/rewirefestival" },
    });

    fireEvent.click(screen.getByRole("button", { name: "+ Añadir red social" }));
    fireEvent.change(screen.getByLabelText("Tipo de red social 2"), {
      target: { value: "BLUESKY" },
    });
    fireEvent.change(screen.getByLabelText("Enlace de la red social 2"), {
      target: { value: "https://bsky.app/profile/rewirefestival.nl" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Crear festival" }));

    await waitFor(() => {
      expect(mockCreateFestivalAction).toHaveBeenCalledWith({
        name: "Rewire",
        location: null,
        locationProvince: null,
        locationRegion: null,
        locationCountry: null,
        locationCountryCode: null,
        locationLatitude: null,
        locationLongitude: null,
        locationPlaceId: null,
        socialLinks: [
          { type: "INSTAGRAM", url: "https://www.instagram.com/rewirefestival" },
          { type: "BLUESKY", url: "https://bsky.app/profile/rewirefestival.nl" },
        ],
      });
    });

    // Returns to catalog showing the created festival with social links, 0 editions, and "+ Nueva edición"
    // Editing is centralized in /admin, not in /festivals
    expect(await screen.findByText("Sin ediciones todavía")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar festival" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Editar en Admin/i })).toHaveAttribute(
      "href",
      "/admin?tab=catalog",
    );
    expect(screen.getByRole("link", { name: /Instagram/i })).toHaveAttribute(
      "href",
      "https://www.instagram.com/rewirefestival",
    );
    expect(screen.getByRole("link", { name: /Bluesky/i })).toHaveAttribute(
      "href",
      "https://bsky.app/profile/rewirefestival.nl",
    );
    fireEvent.click(screen.getByRole("button", { name: "+ Nueva edición" }));

    // Edition form shows dates, year, link, and sync interval, NOT name/city/logo/social inputs
    expect(screen.queryByLabelText("Nombre del festival")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Ciudad del festival")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Logo del festival (opcional)")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ Añadir red social" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Fecha de inicio")).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha de fin")).toBeInTheDocument();
    expect(screen.getByLabelText("Año del festival")).toBeInTheDocument();
    expect(screen.getByLabelText("URL del cartel (opcional)")).toBeInTheDocument();
    expect(screen.getByLabelText("Actualización")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Fecha de inicio"), {
      target: { value: "2027-04-08" },
    });
    fireEvent.change(screen.getByLabelText("Fecha de fin"), {
      target: { value: "2027-04-11" },
    });
    expect(screen.getByLabelText("Año del festival")).toHaveValue(2027);

    fireEvent.change(screen.getByLabelText("URL del cartel (opcional)"), {
      target: { value: "https://www.rewirefestival.nl/lineup" },
    });
    fireEvent.change(screen.getByLabelText("Actualización"), {
      target: { value: "12" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Crear edición" }));

    await waitFor(() => {
      expect(mockCreateFestivalEditionAction).toHaveBeenCalledWith({
        festivalId: "fest_rewire",
        year: 2027,
        startDate: new Date("2027-04-08T00:00:00.000Z"),
        endDate: new Date("2027-04-11T00:00:00.000Z"),
        lineupSourceUrl: "https://www.rewirefestival.nl/lineup",
        autoSyncEnabled: true,
        syncIntervalHours: 12,
      });
    });

    expect(await screen.findByRole("link", { name: /Rewire 2027/i })).toBeInTheDocument();
  });

  it("renders full-row clickable festival and indented edition links without Abrir or Quitar buttons", () => {
    render(
      <I18nProvider initialLocale="es-ES">
        <FestivalsView
          initialFestivals={[
            {
              id: "ed-solo",
              festivalId: "fest-solo",
              brandSlug: "son-do-camino",
              slug: "son-do-camino-2026",
              name: "O Son do Camiño",
              year: 2026,
              location: "Santiago de Compostela",
              startDate: "2026-06-18",
              endDate: "2026-06-20",
              entriesCount: 42,
              logoPath: null,
            },
            {
              id: "ed-multi-1",
              festivalId: "fest-multi",
              brandSlug: "primavera-sound",
              slug: "primavera-sound-2026",
              name: "Primavera Sound",
              year: 2026,
              location: "Barcelona",
              startDate: "2026-06-03",
              endDate: "2026-06-07",
              entriesCount: 120,
              logoPath: null,
            },
            {
              id: "ed-multi-2",
              festivalId: "fest-multi",
              brandSlug: "primavera-sound",
              slug: "primavera-sound-2027",
              name: "Primavera Sound",
              year: 2027,
              location: "Barcelona",
              startDate: "2027-06-02",
              endDate: "2027-06-06",
              entriesCount: 80,
              logoPath: null,
            },
          ]}
          initialCatalog={[]}
          activeFestivalSlug="son-do-camino-2026"
          todayIso="2026-05-01"
        />
      </I18nProvider>,
    );

    expect(screen.queryByRole("button", { name: /Quitar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Abrir$/i })).not.toBeInTheDocument();

    const soloLink = screen.getByRole("link", { name: /O Son do Camiño 2026/i });
    expect(soloLink).toHaveAttribute("href", "/festivals/son-do-camino/2026");
    expect(soloLink).not.toHaveClass("bg-surface");

    const editionLink = screen.getByRole("link", { name: /2027/i });
    expect(editionLink).toHaveAttribute("href", "/festivals/primavera-sound/2027");
    const editionsList = editionLink.closest("ul");
    expect(editionsList).toHaveClass("ml-5");
    expect(editionsList).not.toHaveClass("bg-surface");
  });
});
