// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDashboardView } from "@/components/features/AdminDashboardView";
import type { CatalogFestivalDTO } from "@/components/features/types";
import { I18nProvider } from "@/i18n/context";

const mockRefresh = vi.fn();
const mockAdminUpdateFestivalAction = vi.fn();
const mockAdminUpdateEditionAction = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
    push: vi.fn(),
    replace: vi.fn(),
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

describe("AdminDashboardView catalog festival and edition editing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows admins to edit a festival brand and an annual edition from the Catalog tab", async () => {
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
      },
    });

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
          }}
          initialUsers={[]}
          initialInvitations={[]}
          initialCatalog={sampleCatalog}
        />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Catálogo/i }));

    // Verify link to full edition lineup editor is rendered alongside edit and delete buttons
    const lineupEditorLink = screen.getByRole("link", { name: /Editar cartel/i });
    expect(lineupEditorLink).toHaveAttribute("href", "/festivals/rewire/2027/editar");

    // 1. Edit Festival brand inline
    fireEvent.click(screen.getByRole("button", { name: "Editar festival" }));
    const festNameInput = screen.getByLabelText("Nombre del festival");
    fireEvent.change(festNameInput, { target: { value: "Rewire Festival" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => {
      expect(mockAdminUpdateFestivalAction).toHaveBeenCalledWith(
        expect.objectContaining({
          festivalId: "fest_1",
          name: "Rewire Festival",
          location: "La Haya",
          locationPlaceId: "2747373",
        }),
      );
    });
    expect(await screen.findByText("Rewire Festival")).toBeInTheDocument();
    expect(screen.getByText("Festival actualizado correctamente.")).toBeInTheDocument();

    // 2. Edit Annual Edition inline
    fireEvent.click(screen.getByRole("button", { name: "Editar edición" }));
    fireEvent.change(screen.getByLabelText("Fecha de inicio"), {
      target: { value: "2028-04-06" },
    });
    fireEvent.change(screen.getByLabelText("Fecha de fin"), {
      target: { value: "2028-04-09" },
    });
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
    expect(await screen.findByText("2028")).toBeInTheDocument();
    expect(screen.getByText("Edición actualizada correctamente.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Editar cartel/i })).toHaveAttribute(
      "href",
      "/festivals/rewire/2028/editar",
    );
  });
});
