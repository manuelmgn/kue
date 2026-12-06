import { describe, expect, it } from "vitest";
import { billingNameIncludesAllArtists } from "@/domain/artist-matching";
import {
  type DiscographyArtist,
  type FilterableEntry,
  matchesEntryFilters,
  matchesRatingFilter,
  normalizeLegacyEntryState,
  partitionEntryDiscography,
  resolveStatusOnRating,
  sortAlbumsForShelf,
} from "@/domain/rating";

interface TestAlbum {
  id: string;
  title: string;
  releaseYear: number | null;
  isPinned: boolean;
  mbid: string | null;
  coverPath: string | null;
  artistCredit?: string | null;
  creditedArtistMbids?: string | null;
}

describe("domain/rating", () => {
  it("promotes PENDING and LISTENING to RATED when a rating 1..5 is assigned", () => {
    expect(resolveStatusOnRating("PENDING", 4)).toBe("RATED");
    expect(resolveStatusOnRating("LISTENING", 5)).toBe("RATED");
    expect(resolveStatusOnRating("RATED", 3)).toBe("RATED");
    expect(resolveStatusOnRating("PENDING", null)).toBe("PENDING");
    expect(resolveStatusOnRating("RATED", null)).toBe("LISTENING");
  });

  it("normalizes legacy DISCARDED states to unrated PENDING", () => {
    expect(normalizeLegacyEntryState("DISCARDED", null)).toEqual({
      status: "PENDING",
      preRating: null,
    });
    expect(normalizeLegacyEntryState("DISCARDED", 4)).toEqual({
      status: "PENDING",
      preRating: null,
    });
    expect(normalizeLegacyEntryState("LISTENING", null)).toEqual({
      status: "LISTENING",
      preRating: null,
    });
    expect(normalizeLegacyEntryState(null, null)).toEqual({
      status: "PENDING",
      preRating: null,
    });
  });

  it("detects when a collaboration billingName already includes all artist names", () => {
    expect(
      billingNameIncludesAllArtists("Mabe Fratti, I. la Católica & Concepción Huerta", [
        "Mabe Fratti",
        "I. la Catolica",
        "Concepcion Huerta",
      ]),
    ).toBe(true);
    expect(billingNameIncludesAllArtists("Fuerza Nueva", ["Los Planetas", "Niño de Elche"])).toBe(
      false,
    );
    expect(
      billingNameIncludesAllArtists("Fuerza Nueva feat. Los Planetas", [
        "Los Planetas",
        "Niño de Elche",
      ]),
    ).toBe(false);
  });

  it("evaluates all rating filter buckets accurately", () => {
    expect(matchesRatingFilter(5, "MUST")).toBe(true);
    expect(matchesRatingFilter(4, "MUST")).toBe(true);
    expect(matchesRatingFilter(3, "MUST")).toBe(false);
    expect(matchesRatingFilter(null, "MUST")).toBe(false);
    expect(matchesRatingFilter(2, "LOW")).toBe(true);
    expect(matchesRatingFilter(1, "LOW")).toBe(true);
    expect(matchesRatingFilter(3, "LOW")).toBe(false);
    expect(matchesRatingFilter(null, "UNRATED")).toBe(true);
    expect(matchesRatingFilter(5, "5")).toBe(true);
    expect(matchesRatingFilter(4, "4")).toBe(true);
    expect(matchesRatingFilter(3, "3")).toBe(true);
  });

  it("filters entries by entry-level status, preRating and notes, not artist state", () => {
    const entry: FilterableEntry = {
      billingName: "Mabe Fratti & Bill Orcutt",
      subtitle: "Collaborative Set",
      day: "Sábado 10",
      stage: "Korzo",
      preRating: 4,
      status: "RATED",
      preNotes: "No perder el inicio del concierto",
      artists: [
        {
          name: "Mabe Fratti",
          rating: 5,
          notes: "Cello eléctrico hipnótico imprescindible",
        },
        {
          name: "Bill Orcutt",
          rating: 4,
          notes: "Escuchar Music for Four Guitars",
        },
      ],
    };

    expect(matchesEntryFilters(entry, { query: "hipnotico" })).toBe(true);
    expect(matchesEntryFilters(entry, { query: "four guitars" })).toBe(true);
    expect(matchesEntryFilters(entry, { query: "korzo" })).toBe(true);
    expect(matchesEntryFilters(entry, { query: "inicio del concierto" })).toBe(true);
    expect(matchesEntryFilters(entry, { query: "techno" })).toBe(false);
    expect(matchesEntryFilters(entry, { status: "RATED", rating: "MUST" })).toBe(true);
    expect(matchesEntryFilters(entry, { status: "LISTENING" })).toBe(false);
    expect(matchesEntryFilters(entry, { rating: "UNRATED" })).toBe(false);

    // Global artist ratings must not leak into the entry filter.
    const unratedEntry: FilterableEntry = {
      ...entry,
      preRating: null,
      status: "PENDING",
    };
    expect(matchesEntryFilters(unratedEntry, { rating: "MUST" })).toBe(false);
    expect(matchesEntryFilters(unratedEntry, { rating: "UNRATED" })).toBe(true);

    // Post-festival mode filters by liveRating instead of preRating.
    const pastEntry = { ...entry, preRating: 5, liveRating: 2 };
    expect(matchesEntryFilters(pastEntry, { rating: "MUST", useLiveRating: true })).toBe(false);
    expect(matchesEntryFilters(pastEntry, { rating: "LOW", useLiveRating: true })).toBe(true);
  });

  it("partitions joint albums by shared MBID, credited MBIDs and artistCredit", () => {
    const artists: Array<DiscographyArtist<TestAlbum>> = [
      {
        id: "mabe",
        name: "Mabe Fratti",
        mbid: "mabe-mbid",
        albums: [
          {
            id: "a1",
            title: "Será que ahora podremos entendernos",
            releaseYear: 2021,
            isPinned: false,
            mbid: "joint-mbid",
            coverPath: "/a1.jpg",
          },
          {
            id: "a2",
            title: "Solo album",
            releaseYear: 2022,
            isPinned: false,
            mbid: "solo-mabe",
            coverPath: null,
          },
        ],
      },
      {
        id: "bill",
        name: "Bill Orcutt",
        mbid: "bill-mbid",
        albums: [
          {
            id: "b1",
            title: "Será que ahora podremos entendernos",
            releaseYear: 2021,
            isPinned: true,
            mbid: "joint-mbid",
            coverPath: "/a1.jpg",
          },
          {
            id: "b2",
            title: "Music for Four Guitars",
            releaseYear: 2022,
            isPinned: false,
            mbid: "solo-bill",
            coverPath: null,
            creditedArtistMbids: JSON.stringify(["bill-mbid"]),
          },
          {
            id: "b3",
            title: "Collaboration by credit",
            releaseYear: 2023,
            isPinned: false,
            mbid: null,
            coverPath: null,
            artistCredit: "Mabe Fratti & Bill Orcutt",
          },
        ],
      },
    ];

    const { jointAlbums, individualShelves } = partitionEntryDiscography(artists);

    expect(jointAlbums.map((album) => album.id)).toEqual(["a1", "b3"]);
    expect(jointAlbums.find((album) => album.id === "a1")?.isPinned).toBe(true);
    expect(individualShelves[0]?.albums.map((album) => album.id)).toEqual(["a2"]);
    expect(individualShelves[1]?.albums.map((album) => album.id)).toEqual(["b2"]);
  });

  it("keeps every album in individual shelves when there are no joint releases", () => {
    const artists: Array<DiscographyArtist<TestAlbum>> = [
      {
        id: "solo-a",
        name: "Solo A",
        mbid: null,
        albums: [
          {
            id: "sa1",
            title: "First",
            releaseYear: 2024,
            isPinned: false,
            mbid: "sa1",
            coverPath: null,
            creditedArtistMbids: "[]",
          },
        ],
      },
      {
        id: "solo-b",
        name: "Solo B",
        mbid: null,
        albums: [
          {
            id: "sb1",
            title: "Second",
            releaseYear: 2023,
            isPinned: false,
            mbid: "sb1",
            coverPath: null,
            artistCredit: "Solo B",
          },
        ],
      },
    ];

    const { jointAlbums, individualShelves } = partitionEntryDiscography(artists);

    expect(jointAlbums).toHaveLength(0);
    expect(individualShelves.map((shelf) => shelf.albums.map((album) => album.id))).toEqual([
      ["sa1"],
      ["sb1"],
    ]);
  });

  it("sorts discography shelf with pinned albums first, then newest release year", () => {
    const sorted = sortAlbumsForShelf([
      { id: "1", title: "No Highs", releaseYear: 2023, isPinned: false },
      { id: "2", title: "Virgins", releaseYear: 2013, isPinned: true },
      { id: "3", title: "Ravedeath, 1972", releaseYear: 2011, isPinned: false },
      { id: "4", title: "Unknown Year", releaseYear: null, isPinned: false },
      { id: "5", title: "Konoyo", releaseYear: 2018, isPinned: true },
    ]);

    expect(sorted.map((album) => album.id)).toEqual(["5", "2", "1", "3", "4"]);
  });
});
