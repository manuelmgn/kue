import { describe, expect, it } from "vitest";
import {
  adminListFeedbackSchema,
  adminUpdateFeedbackSchema,
  createFeedbackSchema,
  createFestivalSchema,
  createInvitationSchema,
  disambiguateArtistSchema,
  INVITATION_DEFAULT_DURATION,
  INVITATION_DEFAULT_MAX_USES,
  INVITATION_DURATION_MS,
  importLineupSchema,
  musicBrainzArtistSearchResponseSchema,
  musicBrainzReleaseGroupSchema,
  nullableRatingSchema,
  ratingSchema,
  updateEntryArtistsSchema,
  updateEntryLiveReviewSchema,
  updateEntryPreNotesSchema,
  updateEntryPreRatingSchema,
  updateEntryScheduleSchema,
  updateEntryStatusSchema,
  updateFestivalBrandSchema,
  updateFestivalEditionSchema,
} from "@/domain/schemas";

describe("domain/schemas", () => {
  it("validates integer ratings 1..5 and rejects out-of-range or decimal values", () => {
    expect(ratingSchema.safeParse(1).success).toBe(true);
    expect(ratingSchema.safeParse(5).success).toBe(true);
    expect(ratingSchema.safeParse(0).success).toBe(false);
    expect(ratingSchema.safeParse(6).success).toBe(false);
    expect(ratingSchema.safeParse(4.5).success).toBe(false);
    expect(nullableRatingSchema.safeParse(null).success).toBe(true);
  });

  it("validates festival creation inputs with location metadata and dates", () => {
    const valid = createFestivalSchema.safeParse({
      name: "  Rewire 2027  ",
      year: "2027",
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
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.name).toBe("Rewire 2027");
      expect(valid.data.year).toBe(2027);
      expect(valid.data.locationRegion).toBe("Holanda Meridional");
      expect(valid.data.locationCountryCode).toBe("NL");
      expect(valid.data.startDate?.toISOString().slice(0, 10)).toBe("2027-04-08");
      expect(valid.data.endDate?.toISOString().slice(0, 10)).toBe("2027-04-11");
    }

    expect(createFestivalSchema.safeParse({ name: "", year: 2027 }).success).toBe(false);
    expect(createFestivalSchema.safeParse({ name: "Rewire", year: 1800 }).success).toBe(false);
    expect(
      createFestivalSchema.safeParse({
        name: "Rewire",
        year: 2027,
        startDate: "2027-04-11",
        endDate: "2027-04-08",
      }).success,
    ).toBe(false);
  });

  it("validates disambiguation UUID and entry schedule/live rating", () => {
    expect(
      disambiguateArtistSchema.safeParse({
        artistId: "art_1",
        mbid: "550e8400-e29b-41d4-a716-446655440000",
        country: "CA",
      }).success,
    ).toBe(true);
    expect(
      disambiguateArtistSchema.safeParse({
        artistId: "art_1",
        mbid: "not-a-uuid",
      }).success,
    ).toBe(false);

    expect(
      updateEntryScheduleSchema.safeParse({
        entryId: "ent_1",
        day: "Viernes 09",
        stage: "Grote Kerk",
        setTime: "22:30",
        liveRating: 5,
        liveNotes: "Sonido descomunal",
      }).success,
    ).toBe(true);
  });

  it("validates lineup import payload and strips unknown MusicBrainz fields (no tags)", () => {
    const lineup = importLineupSchema.safeParse({
      festivalId: "fest_1",
      rows: [
        {
          billingName: "BIG|BRAVE",
          artistNames: ["BIG|BRAVE"],
          subtitle: null,
          day: "Sábado",
          stage: "PAARD",
          setTime: null,
          included: true,
        },
      ],
    });
    expect(lineup.success).toBe(true);

    const mb = musicBrainzArtistSearchResponseSchema.parse({
      artists: [
        {
          id: "abc",
          name: "Tim Hecker",
          country: "CA",
          disambiguation: "Canadian electronic musician",
          tags: [{ name: "ambient" }],
        },
      ],
    });
    expect(mb.artists[0]).toEqual({
      id: "abc",
      name: "Tim Hecker",
      country: "CA",
      disambiguation: "Canadian electronic musician",
    });
    expect("tags" in (mb.artists[0] ?? {})).toBe(false);
  });

  it("validates invitation creation defaults, uses 1..5, and supported durations", () => {
    const defaults = createInvitationSchema.parse({});
    expect(defaults.maxUses).toBe(INVITATION_DEFAULT_MAX_USES);
    expect(defaults.maxUses).toBe(2);
    expect(defaults.duration).toBe(INVITATION_DEFAULT_DURATION);
    expect(defaults.duration).toBe("7d");

    for (const uses of [1, 2, 3, 4, 5]) {
      expect(createInvitationSchema.safeParse({ maxUses: uses, duration: "24h" }).success).toBe(
        true,
      );
    }
    expect(createInvitationSchema.safeParse({ maxUses: 0 }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ maxUses: 6 }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ maxUses: 2.5 }).success).toBe(false);

    for (const duration of ["5h", "24h", "72h", "7d", "30d"] as const) {
      expect(createInvitationSchema.safeParse({ duration }).success).toBe(true);
    }
    expect(createInvitationSchema.safeParse({ duration: "1h" }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ duration: "365d" }).success).toBe(false);

    expect(INVITATION_DURATION_MS["5h"]).toBe(5 * 60 * 60 * 1000);
    expect(INVITATION_DURATION_MS["24h"]).toBe(24 * 60 * 60 * 1000);
    expect(INVITATION_DURATION_MS["72h"]).toBe(72 * 60 * 60 * 1000);
    expect(INVITATION_DURATION_MS["7d"]).toBe(7 * 24 * 60 * 60 * 1000);
    expect(INVITATION_DURATION_MS["30d"]).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("validates festival brand and edition update schemas", () => {
    const validBrand = updateFestivalBrandSchema.safeParse({
      festivalId: "fest_1",
      name: "  Primavera Sound  ",
      location: "Barcelona",
      locationCountryCode: "ES",
      locationLatitude: 41.3851,
      locationLongitude: 2.1734,
    });
    expect(validBrand.success).toBe(true);
    if (validBrand.success) {
      expect(validBrand.data.name).toBe("Primavera Sound");
    }
    expect(updateFestivalBrandSchema.safeParse({ festivalId: "fest_1", name: "  " }).success).toBe(
      false,
    );

    const validEdition = updateFestivalEditionSchema.safeParse({
      editionId: "ed_1",
      year: "2028",
      location: "Porto",
      startDate: "2028-06-08",
      endDate: "2028-06-10",
      lineupSourceUrl: "https://example.com/lineup",
    });
    expect(validEdition.success).toBe(true);
    if (validEdition.success) {
      expect(validEdition.data.year).toBe(2028);
    }

    expect(
      updateFestivalEditionSchema.safeParse({
        editionId: "ed_1",
        year: 2028,
        startDate: "2028-06-12",
        endDate: "2028-06-10",
      }).success,
    ).toBe(false);
    expect(
      updateFestivalEditionSchema.safeParse({
        editionId: "ed_1",
        year: 2028,
        lineupSourceUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
  });

  it("validates entry-level pre-rating, status, notes, live review and artist editing schemas", () => {
    expect(updateEntryPreRatingSchema.safeParse({ entryId: "entry_1", preRating: 5 }).success).toBe(
      true,
    );
    expect(
      updateEntryPreRatingSchema.safeParse({ entryId: "entry_1", preRating: null }).success,
    ).toBe(true);
    expect(updateEntryPreRatingSchema.safeParse({ entryId: "entry_1", preRating: 0 }).success).toBe(
      false,
    );
    expect(updateEntryPreRatingSchema.safeParse({ entryId: "entry_1", preRating: 6 }).success).toBe(
      false,
    );
    expect(updateEntryPreRatingSchema.safeParse({ entryId: "", preRating: 3 }).success).toBe(false);

    expect(
      updateEntryStatusSchema.safeParse({ entryId: "entry_1", status: "LISTENING" }).success,
    ).toBe(true);
    expect(
      updateEntryStatusSchema.safeParse({ entryId: "entry_1", status: "UNKNOWN" }).success,
    ).toBe(false);

    expect(
      updateEntryPreNotesSchema.safeParse({ entryId: "entry_1", preNotes: "No perder el inicio" })
        .success,
    ).toBe(true);
    expect(
      updateEntryPreNotesSchema.safeParse({ entryId: "entry_1", preNotes: "x".repeat(10_001) })
        .success,
    ).toBe(false);

    expect(
      updateEntryLiveReviewSchema.safeParse({
        entryId: "entry_1",
        liveRating: 4,
        liveNotes: "Sonido brutal",
      }).success,
    ).toBe(true);
    expect(
      updateEntryLiveReviewSchema.safeParse({ entryId: "entry_1", liveRating: null }).success,
    ).toBe(true);
    expect(
      updateEntryLiveReviewSchema.safeParse({ entryId: "entry_1", liveRating: 7 }).success,
    ).toBe(false);

    expect(
      updateEntryArtistsSchema.safeParse({
        entryId: "entry_1",
        billingName: "Mabe Fratti & Bill Orcutt",
        subtitle: null,
        artistNames: ["Mabe Fratti", "Bill Orcutt"],
      }).success,
    ).toBe(true);
    expect(
      updateEntryArtistsSchema.safeParse({
        entryId: "entry_1",
        billingName: "   ",
        subtitle: null,
        artistNames: ["Mabe Fratti"],
      }).success,
    ).toBe(false);
    expect(
      updateEntryArtistsSchema.safeParse({
        entryId: "entry_1",
        billingName: "Mabe Fratti",
        subtitle: null,
        artistNames: [],
      }).success,
    ).toBe(false);
  });

  it("accepts optional MusicBrainz artist-credit on release groups", () => {
    const minimal = musicBrainzReleaseGroupSchema.safeParse({
      id: "rg-1",
      title: "No Highs",
      "primary-type": "Album",
    });
    expect(minimal.success).toBe(true);

    const credited = musicBrainzReleaseGroupSchema.safeParse({
      id: "rg-2",
      title: "Será que ahora podremos entendernos",
      "primary-type": "Album",
      "artist-credit": [
        {
          name: "Mabe Fratti",
          joinphrase: " & ",
          artist: { id: "mbid-mabe", name: "Mabe Fratti" },
        },
        { name: "Bill Orcutt", artist: { id: "mbid-bill", name: "Bill Orcutt" } },
      ],
    });
    expect(credited.success).toBe(true);
    if (credited.success) {
      expect(credited.data["artist-credit"]).toHaveLength(2);
      expect(credited.data["artist-credit"]?.[0]?.joinphrase).toBe(" & ");
    }
  });

  it("validates feedback creation, admin listing, and admin update schemas", () => {
    expect(
      createFeedbackSchema.safeParse({
        type: "SUGGESTION",
        title: "Filtro rápido",
        message: "Añadir un botón de filtro rápido en la barra superior.",
      }).success,
    ).toBe(true);

    expect(
      createFeedbackSchema.safeParse({
        type: "BUG",
        title: "No",
        message: "Corto",
      }).success,
    ).toBe(false);

    const defaults = adminListFeedbackSchema.parse({});
    expect(defaults).toEqual({
      status: "ALL",
      type: "ALL",
      page: 1,
      pageSize: 25,
    });

    expect(adminUpdateFeedbackSchema.safeParse({ feedbackId: "fb_1" }).success).toBe(false);
    expect(
      adminUpdateFeedbackSchema.safeParse({
        feedbackId: "fb_1",
        status: "RESOLVED",
        adminNote: "Solucionado",
      }).success,
    ).toBe(true);
  });
});
