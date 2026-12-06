// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminArtistsPanel } from "@/components/features/AdminArtistsPanel";
import type { AdminArtistListDTO, AdminArtistRowDTO } from "@/components/features/types";
import { I18nProvider } from "@/i18n/context";

const mockRefresh = vi.fn();
const mockAdminListArtistsAction = vi.fn();
const mockAdminCreateArtistAction = vi.fn();
const mockAdminAddArtistAliasAction = vi.fn();
const mockAdminRemoveArtistAliasAction = vi.fn();
const mockAdminDeleteArtistAction = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("@/actions/admin-actions", () => ({
  adminListArtistsAction: (...args: unknown[]) => mockAdminListArtistsAction(...args),
  adminGetArtistRowAction: vi.fn(),
  adminCreateArtistAction: (...args: unknown[]) => mockAdminCreateArtistAction(...args),
  adminUpdateArtistAction: vi.fn(),
  adminAddArtistAliasAction: (...args: unknown[]) => mockAdminAddArtistAliasAction(...args),
  adminRemoveArtistAliasAction: (...args: unknown[]) => mockAdminRemoveArtistAliasAction(...args),
  adminMergeArtistsAction: vi.fn(),
  adminResyncArtistAction: vi.fn(),
  adminDeleteArtistAction: (...args: unknown[]) => mockAdminDeleteArtistAction(...args),
}));

vi.mock("@/actions/artist-actions", () => ({
  disambiguateArtistAction: vi.fn(),
  forceArtistPhotoSearchAction: vi.fn(),
}));

const sampleArtist: AdminArtistRowDTO = {
  id: "art_1",
  name: "Four Tet",
  aliases: [{ id: "al_1", name: "KH" }],
  mbid: "11111111-1111-4111-8111-111111111111",
  country: "GB",
  imagePath: null,
  imageLocked: false,
  syncStatus: "SYNCED",
  syncError: null,
  albumsCount: 12,
  ratingsCount: 3,
  festivals: [],
  createdAt: "2026-12-01T00:00:00.000Z",
};

const initialList: AdminArtistListDTO = {
  items: [sampleArtist],
  total: 1,
  page: 1,
  pageSize: 50,
};

describe("AdminArtistsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders artists with aliases and creates a new unassigned artist", async () => {
    const onDelta = vi.fn();
    const createdArtist: AdminArtistRowDTO = {
      ...sampleArtist,
      id: "art_2",
      name: "Bicep",
      aliases: [{ id: "al_2", name: "CHROMA" }],
      mbid: null,
      syncStatus: "PENDING",
    };

    mockAdminCreateArtistAction.mockResolvedValue({ ok: true, data: createdArtist });
    mockAdminListArtistsAction.mockResolvedValue({
      ok: true,
      data: { items: [createdArtist, sampleArtist], total: 2, page: 1, pageSize: 50 },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <AdminArtistsPanel initialData={initialList} onTotalArtistsChange={onDelta} />
      </I18nProvider>,
    );

    expect(screen.getByText("Four Tet")).toBeInTheDocument();
    expect(screen.getByText("KH")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "+ Nuevo artista" }));
    fireEvent.change(screen.getByLabelText("Nombre principal"), { target: { value: "Bicep" } });
    fireEvent.change(screen.getByLabelText("Otros nombres / alias (separados por comas)"), {
      target: { value: "CHROMA" },
    });
    fireEvent.change(screen.getByLabelText("País (opcional)"), { target: { value: "GB" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear artista" }));

    await waitFor(() => {
      expect(mockAdminCreateArtistAction).toHaveBeenCalledWith({
        name: "Bicep",
        aliases: ["CHROMA"],
        country: "GB",
      });
    });

    expect(onDelta).toHaveBeenCalledWith(1);
    expect(await screen.findByText("Bicep")).toBeInTheDocument();
  });

  it("expands artist management panel to add an alias and shows photo controls", async () => {
    const updatedArtist: AdminArtistRowDTO = {
      ...sampleArtist,
      aliases: [
        { id: "al_1", name: "KH" },
        { id: "al_3", name: "Wingdings" },
      ],
    };
    mockAdminAddArtistAliasAction.mockResolvedValue({ ok: true, data: updatedArtist });

    render(
      <I18nProvider initialLocale="es-ES">
        <AdminArtistsPanel initialData={initialList} onTotalArtistsChange={vi.fn()} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Gestionar" }));

    // Photo controls are visible inside the expanded panel
    expect(screen.getByText("Foto del artista")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Subir foto" })).toBeInTheDocument();

    // Add a new alias
    const aliasInput = screen.getByPlaceholderText("Nuevo nombre alternativo...");
    fireEvent.change(aliasInput, { target: { value: "Wingdings" } });
    fireEvent.click(screen.getByRole("button", { name: "Añadir alias" }));

    await waitFor(() => {
      expect(mockAdminAddArtistAliasAction).toHaveBeenCalledWith({
        artistId: "art_1",
        name: "Wingdings",
      });
    });

    expect(await screen.findByText("Wingdings")).toBeInTheDocument();
  });
});
