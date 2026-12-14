// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SocialPostList } from "@/components/features/SocialPostList";
import type { SocialPostItemDTO } from "@/components/features/types";
import { I18nProvider } from "@/i18n/context";

const baseAuthor = {
  id: "user-1",
  username: "alice",
  displayName: "Alice",
  avatarPath: null,
};

const festival = {
  id: "ed-1",
  slug: "primavera-sound-2026",
  brandSlug: "primavera-sound",
  name: "Primavera Sound",
  year: 2026,
  location: "Barcelona",
};

describe("SocialPostList", () => {
  it("renders ARTIST_REVIEW as a global artist rating with no festival link or badge", () => {
    const posts: SocialPostItemDTO[] = [
      {
        id: "artist:user-1:artist-1",
        kind: "ARTIST_REVIEW",
        createdAt: "2026-06-01T12:00:00.000Z",
        author: baseAuthor,
        artist: { id: "artist-1", name: "Kali Malone", imagePath: null },
        festival: null,
        entry: null,
        rating: 5,
        notes: null,
      },
      {
        id: "pre:user-1:entry-1",
        kind: "ENTRY_PRE_REVIEW",
        createdAt: "2026-06-01T11:00:00.000Z",
        author: baseAuthor,
        artist: { id: "artist-1", name: "Kali Malone", imagePath: null },
        festival,
        entry: { id: "entry-1", billingName: "Kali Malone", day: "Viernes", stage: "Auditori" },
        rating: 4,
        notes: null,
      },
    ];

    render(
      <I18nProvider initialLocale="es-ES">
        <SocialPostList posts={posts} />
      </I18nProvider>,
    );

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);

    // First item: ARTIST_REVIEW -> muted action label ("valoró"), no festival name, links to /search?q=
    expect(items[0]).toHaveTextContent("valoró");
    expect(items[0]).not.toHaveTextContent("Primavera Sound");
    const artistLink = items[0]?.querySelector('a[href="/search?q=Kali%20Malone"]');
    expect(artistLink).toBeTruthy();

    // First row contains author + date + action on the same line
    const firstRow = items[0]?.querySelector("div > div:first-child");
    expect(firstRow).toHaveTextContent("@alice");
    expect(firstRow).toHaveTextContent("valoró");

    // Second row contains title (up to 2 lines) + score block
    expect(artistLink).toHaveClass("line-clamp-2");

    // Second item: ENTRY_PRE_REVIEW -> single combined festival + "ganas" button + entry link
    const combinedBadge = items[1]?.querySelector('a[href="/festivals/primavera-sound/2026"]');
    expect(combinedBadge).toHaveTextContent("Primavera Sound 2026");
    expect(combinedBadge).toHaveTextContent("ganas");
    const entryLink = items[1]?.querySelector(
      'a[href="/festivals/primavera-sound/2026/cartel?entry=entry-1"]',
    );
    expect(entryLink).toBeTruthy();
  });
});
