// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MusicServicesProvider } from "@/components/features/MusicServicesContext";
import { MusicServicesSettings } from "@/components/features/MusicServicesSettings";
import { AlbumMusicLinks, ExternalMusicLinks } from "@/components/ui/ExternalMusicLinks";
import {
  DEFAULT_MUSIC_SERVICES,
  getAlbumServicesFromSelection,
  parseUserMusicServices,
  updateMusicServicesSchema,
} from "@/domain/music-services";
import { I18nProvider } from "@/i18n/context";

const mockUpdateMusicServicesAction = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("@/actions/settings-actions", () => ({
  setLocaleAction: vi.fn(),
  updateMusicServicesAction: (...args: unknown[]) => mockUpdateMusicServicesAction(...args),
}));

describe("domain/music-services", () => {
  it("validates min 2 and max 5 music services and deduplicates", () => {
    expect(updateMusicServicesSchema.safeParse({ services: ["spotify"] }).success).toBe(false);
    expect(updateMusicServicesSchema.safeParse({ services: ["spotify", "spotify"] }).success).toBe(
      false,
    );
    expect(updateMusicServicesSchema.safeParse({ services: ["spotify", "qobuz"] }).success).toBe(
      true,
    );
    expect(
      updateMusicServicesSchema.safeParse({
        services: ["appleMusic", "spotify", "qobuz", "youtube", "youtubeLive"],
      }).success,
    ).toBe(true);
    expect(
      updateMusicServicesSchema.safeParse({
        services: ["appleMusic", "spotify", "qobuz", "amazonMusic", "youtube", "youtubeLive"],
      }).success,
    ).toBe(false);
    expect(updateMusicServicesSchema.safeParse({ services: ["bandcamp", "spotify"] }).success).toBe(
      false,
    );
  });

  it("parses stored JSON safely and falls back to defaults on invalid or < 2 entries", () => {
    expect(parseUserMusicServices(null)).toEqual([...DEFAULT_MUSIC_SERVICES]);
    expect(parseUserMusicServices("not-json")).toEqual([...DEFAULT_MUSIC_SERVICES]);
    expect(parseUserMusicServices('["spotify"]')).toEqual([...DEFAULT_MUSIC_SERVICES]);
    expect(parseUserMusicServices('["qobuz","spotify","youtube"]')).toEqual([
      "qobuz",
      "spotify",
      "youtube",
    ]);
  });

  it("filters album-compatible services from user selection", () => {
    expect(getAlbumServicesFromSelection(["spotify", "qobuz", "youtubeLive"])).toEqual([
      "spotify",
      "qobuz",
    ]);
    expect(getAlbumServicesFromSelection(["youtube", "youtubeLive"])).toEqual(["youtube"]);
  });
});

describe("MusicServicesSettings & ExternalMusicLinks adaptive layouts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows toggling music services and locks unchecking at minimum 2", async () => {
    mockUpdateMusicServicesAction.mockResolvedValue({
      ok: true,
      data: { services: ["spotify", "qobuz"] },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <MusicServicesProvider initialServices={["spotify", "qobuz", "youtube"]}>
          <MusicServicesSettings />
        </MusicServicesProvider>
      </I18nProvider>,
    );

    expect(screen.getByText("3/5 ACTIVOS")).toBeInTheDocument();

    const youtubeBtn = screen.getByRole("button", { name: /^YouTube\s+ACTIVO$/i });
    fireEvent.click(youtubeBtn);

    await waitFor(() => {
      expect(mockUpdateMusicServicesAction).toHaveBeenCalledWith({
        services: ["spotify", "qobuz"],
      });
    });

    expect(await screen.findByText("2/5 ACTIVOS")).toBeInTheDocument();
    // Remaining 2 active services are disabled to enforce min 2
    expect(screen.getByRole("button", { name: /Spotify/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Qobuz/i })).toBeDisabled();
    // Inactive services can still be enabled consecutively without reloading
    const appleBtn = screen.getByRole("button", { name: /Apple Music/i });
    expect(appleBtn).not.toBeDisabled();

    mockUpdateMusicServicesAction.mockResolvedValue({
      ok: true,
      data: { services: ["appleMusic", "spotify", "qobuz"] },
    });
    fireEvent.click(appleBtn);

    await waitFor(() => {
      expect(mockUpdateMusicServicesAction).toHaveBeenLastCalledWith({
        services: ["appleMusic", "spotify", "qobuz"],
      });
    });
    expect(await screen.findByText("3/5 ACTIVOS")).toBeInTheDocument();
  });

  it("locks inactive 6th service when 5 services are already active", () => {
    render(
      <I18nProvider initialLocale="es-ES">
        <MusicServicesProvider
          initialServices={["appleMusic", "spotify", "qobuz", "youtube", "youtubeLive"]}
        >
          <MusicServicesSettings />
        </MusicServicesProvider>
      </I18nProvider>,
    );

    expect(screen.getByText("5/5 ACTIVOS")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Amazon Music/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Spotify/i })).not.toBeDisabled();
  });

  it("renders balanced adaptive grids for 2, 3, 4, and 5 active services", () => {
    const { container, rerender } = render(
      <ExternalMusicLinks query="Four Tet" services={["spotify", "qobuz"]} />,
    );
    expect(container.querySelectorAll("a")).toHaveLength(2);
    expect(container.firstElementChild?.className).toContain("grid-cols-2");

    rerender(<ExternalMusicLinks query="Four Tet" services={["appleMusic", "spotify", "qobuz"]} />);
    expect(container.querySelectorAll("a")).toHaveLength(3);
    expect(container.firstElementChild?.className).toContain("grid-cols-3");

    rerender(
      <ExternalMusicLinks
        query="Four Tet"
        size="md"
        services={["appleMusic", "spotify", "qobuz", "youtube"]}
      />,
    );
    expect(container.querySelectorAll("a")).toHaveLength(4);
    expect(container.firstElementChild?.className).toContain("sm:grid-cols-4");

    rerender(
      <ExternalMusicLinks
        query="Four Tet"
        services={["appleMusic", "spotify", "qobuz", "youtube", "youtubeLive"]}
      />,
    );
    expect(container.querySelectorAll("a")).toHaveLength(5);
    expect(container.querySelector(".grid-cols-3")?.querySelectorAll("a")).toHaveLength(3);
    expect(container.querySelector(".grid-cols-2")?.querySelectorAll("a")).toHaveLength(2);
  });

  it("renders balanced AlbumMusicLinks grids for 1, 2, 3, 4, and 5 album services including Amazon Music", () => {
    const { container, rerender } = render(
      <AlbumMusicLinks
        artistName="Tim Hecker"
        albumTitle="Virgins"
        services={["youtube", "youtubeLive"]}
      />,
    );
    expect(container.querySelectorAll("a")).toHaveLength(1);
    expect(container.firstElementChild?.className).toContain("grid-cols-1");

    rerender(
      <AlbumMusicLinks
        artistName="Tim Hecker"
        albumTitle="Virgins"
        services={["amazonMusic", "spotify"]}
      />,
    );
    expect(container.querySelectorAll("a")).toHaveLength(2);
    expect(container.firstElementChild?.className).toContain("grid-cols-2");

    rerender(
      <AlbumMusicLinks
        artistName="Tim Hecker"
        albumTitle="Virgins"
        services={["appleMusic", "spotify", "qobuz", "amazonMusic", "youtube"]}
      />,
    );
    expect(container.querySelectorAll("a")).toHaveLength(5);
    expect(container.querySelector(".grid-cols-3")?.querySelectorAll("a")).toHaveLength(3);
    expect(container.querySelector(".grid-cols-2")?.querySelectorAll("a")).toHaveLength(2);
  });
});
