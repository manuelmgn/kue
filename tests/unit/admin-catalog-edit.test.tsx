// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDashboardView } from "@/components/features/AdminDashboardView";
import { AdminEditionEditorView } from "@/components/features/AdminEditionEditorView";
import type { CatalogFestivalDTO, FestivalEditDTO } from "@/components/features/types";
import { I18nProvider } from "@/i18n/context";

const mockRefresh = vi.fn();
const mockReplace = vi.fn();
const mockAdminUpdateFestivalAction = vi.fn();
const mockAdminUpdateEditionAction = vi.fn();
const mockCreateFestivalAction = vi.fn();
const mockCreateFestivalEditionAction = vi.fn();
const mockUpdateEntryScheduleAction = vi.fn();
const mockAdminUpdateEntryArtistsAction = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
    push: vi.fn(),
    replace: mockReplace,
    prefetch: vi.fn(),
  }),
}));

vi.mock("@/actions/admin-actions", () => ({
  adminCreateInvitationAction: vi.fn(),
  adminCreateUserAction: vi.fn(),
  adminDeleteEditionAction: vi.fn(),
  adminDeleteFestivalAction: vi.fn(),
  adminDeleteUserAction: vi.fn(),
  adminResetPasswordAction: vi.fn(),
  adminRevokeInvitationAction: vi.fn(),
  adminSetUserActiveAction: vi.fn(),
  adminSetUserRoleAction: vi.fn(),
  adminUpdateFestivalAction: (...args: unknown[]) => mockAdminUpdateFestivalAction(...args),
  adminUpdateEditionAction: (...args: unknown[]) => mockAdminUpdateEditionAction(...args),
}));

vi.mock("@/actions/entry-actions", () => ({
  adminUpdateEntryArtistsAction: (...args: unknown[]) => mockAdminUpdateEntryArtistsAction(...args),
  deleteEntryAction: vi.fn(),
  getEntryDetailAction: vi.fn(),
  saveEntryPreNotesAction: vi.fn(),
  setEntryPreRatingAction: vi.fn(),
  setEntryStatusAction: vi.fn(),
  updateEntryScheduleAction: (...args: unknown[]) => mockUpdateEntryScheduleAction(...args),
}));

vi.mock("@/actions/import-actions", () => ({
  importLineupAction: vi.fn(),
}));

vi.mock("@/actions/festival-actions", () => ({
  applyPendingLineupDiffAction: vi.fn(),
  checkFestivalLineupAction: vi.fn(),
  createFestivalAction: (...args: unknown[]) => mockCreateFestivalAction(...args),
  createFestivalEditionAction: (...args: unknown[]) => mockCreateFestivalEditionAction(...args),
  dismissPendingLineupDiffAction: vi.fn(),
  updateFestivalSyncConfigAction: vi.fn(),
}));

const sampleCatalog: CatalogFestivalDTO[] = [
  {
    id: "fest_1",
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
    socialLinks: [{ type: "WEBSITE", url: "https://www.rewirefestival.nl" }],
    editions: [
      {
        id: "ed_2027",
        festivalId: "fest_1",
        slug: "rewire-2027",
        year: 2027,
        location: "La Haya",
        locationProvince: "Gemeente Den Haag",
        locationRegion: "Holanda Meridional",
        locationCountry: "Países Bajos",
        locationCountryCode: "NL",
        locationLatitude: 52.07667,
        locationLongitude: 4.29861,
        locationPlaceId: "2747373",
        startDate: "2027-04-08",
        endDate: "2027-04-11",
        lineupSourceUrl: "https://www.rewirefestival.nl/lineup",
        entriesCount: 12,
        followersCount: 3,
        isAdded: true,
      },
    ],
  },
];

const sampleEdition: FestivalEditDTO = {
  id: "ed_2027",
  festivalId: "fest_1",
  brandSlug: "rewire",
  slug: "rewire-2027",
  name: "Rewire",
  year: 2027,
  location: "La Haya",
  locationProvince: "Gemeente Den Haag",
  locationRegion: "Holanda Meridional",
  locationCountry: "Países Bajos",
  locationCountryCode: "NL",
  locationLatitude: 52.07667,
  locationLongitude: 4.29861,
  locationPlaceId: "2747373",
  startDate: "2027-04-08",
  endDate: "2027-04-11",
  lineupSourceUrl: "https://www.rewirefestival.nl/lineup",
  autoSyncEnabled: false,
  autoSyncMode: "REVIEW",
  syncIntervalHours: 24,
  lastLineupSyncAt: null,
  lastLineupSyncError: null,
  pendingLineupDiff: null,
  existingYears: [2027, 2026],
};

describe("Unified Admin festival and edition editing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("separates general festival editing in Admin Catalog from unified edition editing links", async () => {
    mockAdminUpdateFestivalAction.mockResolvedValue({
      ok: true,
      data: {
        id: "fest_1",
        slug: "rewire",
        name: "Rewire Festival",
        location: "La Haya",
        locationProvince: "Gemeente Den Haag",
        locationRegion: "Holanda Meridional",
        locationCountry: "Países Bajos",
        locationCountryCode: "NL",
        locationLatitude: 52.07667,
        locationLongitude: 4.29861,
        locationPlaceId: "2747373",
        logoPath: null,
        socialLinks: [{ type: "WEBSITE", url: "https://www.rewirefestival.nl" }],
      },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <AdminDashboardView
          currentUserId="admin_1"
          initialStats={{
            totalUsers: 1,
            activeUsers: 1,
            adminUsers: 1,
            activeSessions: 1,
            totalFestivals: 1,
            totalEditions: 1,
            totalArtists: 12,
            activeInvitations: 0,
            openFeedback: 0,
          }}
          initialUsers={[]}
          initialInvitations={[]}
          initialCatalog={sampleCatalog}
        />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Catálogo/i }));

    // Each edition has a single unified link to the Admin Edition Editor (no duplicate inline button)
    const editionEditorLink = screen.getByRole("link", { name: /Editar edición/i });
    expect(editionEditorLink).toHaveAttribute("href", "/admin/festivals/rewire/2027");
    expect(screen.queryByRole("button", { name: "Editar edición" })).not.toBeInTheDocument();

    // Edit general festival data inline (name, location, logo, web & social links only)
    fireEvent.click(screen.getByRole("button", { name: "Editar festival" }));
    const festNameInput = screen.getByLabelText("Nombre del festival");
    expect(screen.queryByLabelText("Fecha de inicio")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Año del festival")).not.toBeInTheDocument();

    fireEvent.change(festNameInput, { target: { value: "Rewire Festival" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => {
      expect(mockAdminUpdateFestivalAction).toHaveBeenCalledWith(
        expect.objectContaining({
          festivalId: "fest_1",
          name: "Rewire Festival",
          location: "La Haya",
          locationPlaceId: "2747373",
          socialLinks: [{ type: "WEBSITE", url: "https://www.rewirefestival.nl" }],
        }),
      );
    });
    expect(await screen.findByText("Rewire Festival")).toBeInTheDocument();
    expect(screen.getByText("Festival actualizado correctamente.")).toBeInTheDocument();
  });

  it("edits only edition-specific fields in AdminEditionEditorView and links back to general festival data", async () => {
    mockAdminUpdateEditionAction.mockResolvedValue({
      ok: true,
      data: {
        id: "ed_2027",
        festivalId: "fest_1",
        brandSlug: "rewire",
        slug: "rewire-2027",
        year: 2028,
        location: "La Haya",
        locationProvince: "Gemeente Den Haag",
        locationRegion: "Holanda Meridional",
        locationCountry: "Países Bajos",
        locationCountryCode: "NL",
        locationLatitude: 52.07667,
        locationLongitude: 4.29861,
        locationPlaceId: "2747373",
        startDate: "2028-04-06",
        endDate: "2028-04-09",
        lineupSourceUrl: "https://www.rewirefestival.nl/2028",
      },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <AdminEditionEditorView edition={sampleEdition} initialEntries={[]} hasGeminiApiKey />
      </I18nProvider>,
    );

    // Brand-only fields are absent from the edition editor
    expect(screen.queryByLabelText("Nombre del festival")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Logo del festival (opcional)")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ Añadir red social" })).not.toBeInTheDocument();

    // Navigation back to catalog and to general festival editor
    expect(screen.getByRole("link", { name: /Volver al catálogo/i })).toHaveAttribute(
      "href",
      "/admin?tab=catalog",
    );
    expect(
      screen.getAllByRole("link", { name: /Datos generales del festival/i })[0],
    ).toHaveAttribute("href", "/admin?tab=catalog&editFestival=fest_1");

    // Edit edition dates, year, and lineup source URL
    fireEvent.change(screen.getByLabelText("Fecha de inicio"), {
      target: { value: "2028-04-06" },
    });
    fireEvent.change(screen.getByLabelText("Fecha de fin"), {
      target: { value: "2028-04-09" },
    });
    expect(screen.getByLabelText("Año del festival")).toHaveValue(2028);
    fireEvent.change(screen.getByLabelText("URL del cartel (opcional)"), {
      target: { value: "https://www.rewirefestival.nl/2028" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => {
      expect(mockAdminUpdateEditionAction).toHaveBeenCalledWith(
        expect.objectContaining({
          editionId: "ed_2027",
          year: 2028,
          location: "La Haya",
          locationPlaceId: "2747373",
          lineupSourceUrl: "https://www.rewirefestival.nl/2028",
        }),
      );
    });
    expect(mockReplace).toHaveBeenCalledWith("/admin/festivals/rewire/2028");
  });

  it("opens the Catalog tab with the general festival editor expanded when initialEditFestivalId is provided", () => {
    render(
      <I18nProvider initialLocale="es-ES">
        <AdminDashboardView
          currentUserId="admin_1"
          initialStats={{
            totalUsers: 1,
            activeUsers: 1,
            adminUsers: 1,
            activeSessions: 1,
            totalFestivals: 1,
            totalEditions: 1,
            totalArtists: 12,
            activeInvitations: 0,
            openFeedback: 0,
          }}
          initialUsers={[]}
          initialInvitations={[]}
          initialCatalog={sampleCatalog}
          initialTab="catalog"
          initialEditFestivalId="fest_1"
        />
      </I18nProvider>,
    );

    expect(screen.getByRole("tab", { name: /Catálogo/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Nombre del festival")).toHaveValue("Rewire");
  });

  it("allows admins to create a festival (general data) and a new edition directly from Admin Catalog", async () => {
    mockCreateFestivalAction.mockResolvedValue({
      ok: true,
      data: {
        id: "fest_primavera",
        slug: "primavera-sound",
        name: "Primavera Sound",
        location: null,
        locationProvince: null,
        locationRegion: null,
        locationCountry: null,
        locationCountryCode: null,
        locationLatitude: null,
        locationLongitude: null,
        locationPlaceId: null,
        logoPath: null,
        socialLinks: [],
        editions: [],
      },
    });

    mockCreateFestivalEditionAction.mockResolvedValue({
      ok: true,
      data: {
        id: "ed_ps_2027",
        festivalId: "fest_primavera",
        brandSlug: "primavera-sound",
        slug: "primavera-sound-2027",
        name: "Primavera Sound",
        year: 2027,
        location: null,
        initialEntriesCount: 0,
        initialNewArtistsCount: 0,
        initialSyncError: null,
      },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <AdminDashboardView
          currentUserId="admin_1"
          initialStats={{
            totalUsers: 1,
            activeUsers: 1,
            adminUsers: 1,
            activeSessions: 1,
            totalFestivals: 0,
            totalEditions: 0,
            totalArtists: 0,
            activeInvitations: 0,
            openFeedback: 0,
          }}
          initialUsers={[]}
          initialInvitations={[]}
          initialCatalog={[]}
          initialTab="catalog"
        />
      </I18nProvider>,
    );

    // Create festival (general fields only)
    fireEvent.click(screen.getByRole("button", { name: /\+ Crear nuevo festival/i }));
    expect(screen.getByLabelText("Nombre del festival")).toBeInTheDocument();
    expect(screen.queryByLabelText("Año del festival")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Nombre del festival"), {
      target: { value: "Primavera Sound" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear festival" }));

    await waitFor(() => {
      expect(mockCreateFestivalAction).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Primavera Sound", socialLinks: [] }),
      );
    });
    expect(await screen.findByText("Primavera Sound")).toBeInTheDocument();

    // Create edition under the newly created festival
    fireEvent.click(screen.getByRole("button", { name: /\+ Nueva edición/i }));
    fireEvent.change(screen.getByLabelText("Fecha de inicio"), {
      target: { value: "2027-06-03" },
    });
    fireEvent.change(screen.getByLabelText("Fecha de fin"), {
      target: { value: "2027-06-05" },
    });
    fireEvent.change(screen.getByLabelText("URL del cartel (opcional)"), {
      target: { value: "https://www.primaverasound.com/lineup" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear edición" }));

    await waitFor(() => {
      expect(mockCreateFestivalEditionAction).toHaveBeenCalledWith(
        expect.objectContaining({
          festivalId: "fest_primavera",
          year: 2027,
          lineupSourceUrl: "https://www.primaverasound.com/lineup",
          autoSyncEnabled: true,
        }),
      );
    });
    expect(await screen.findByRole("link", { name: /Editar edición/i })).toHaveAttribute(
      "href",
      "/admin/festivals/primavera-sound/2027",
    );
  });

  it("allows admins to edit an artist entry schedule inline in AdminEditionEditorView", async () => {
    mockUpdateEntryScheduleAction.mockResolvedValue({
      ok: true,
      data: {
        id: "entry_1",
        day: "Sábado 10",
        stage: "Korzo",
        setTime: "21:30",
        liveRating: null,
        liveNotes: "",
      },
    });
    mockAdminUpdateEntryArtistsAction.mockResolvedValue({
      ok: true,
      data: { id: "entry_1", artistIds: ["mabe-fratti"] },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <AdminEditionEditorView
          edition={sampleEdition}
          initialEntries={[
            {
              id: "entry_1",
              festivalId: "ed_2027",
              billingName: "Mabe Fratti",
              subtitle: null,
              day: null,
              stage: null,
              setTime: null,
              status: "PENDING",
              preRating: null,
              preNotes: "",
              liveRating: null,
              liveNotes: "",
              artists: [
                {
                  id: "artist_mabe",
                  name: "Mabe Fratti",
                  country: null,
                  imagePath: null,
                  rating: null,
                  notes: "",
                  syncStatus: "SYNCED",
                },
              ],
            },
          ]}
          hasGeminiApiKey
        />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Artistas \(1\)/i }));
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    fireEvent.change(screen.getByLabelText("Día"), { target: { value: "Sábado 10" } });
    fireEvent.change(screen.getByLabelText("Escenario"), { target: { value: "Korzo" } });
    fireEvent.change(screen.getByLabelText("Hora"), { target: { value: "21:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar pase" }));

    await waitFor(() => {
      expect(mockUpdateEntryScheduleAction).toHaveBeenCalledWith({
        entryId: "entry_1",
        day: "Sábado 10",
        stage: "Korzo",
        setTime: "21:30",
        slots: [{ day: "Sábado 10", stage: "Korzo", setTime: "21:30" }],
      });
    });
    expect(await screen.findByText(/Sábado 10 · 21:30 · Korzo/i)).toBeInTheDocument();
  });
});
