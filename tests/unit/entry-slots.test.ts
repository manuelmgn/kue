import { describe, expect, it } from "vitest";
import {
  buildEntryIdentityKey,
  formatEntryScheduleSummary,
  mergeEntrySlots,
  parseEntrySlots,
  serializeEntrySlots,
} from "@/domain/entry-slots";
import { buildComparisonMatrix, organizeJointAgendaEntries } from "@/domain/group-planning";
import { parseRawLineup } from "@/domain/lineup-parser";

describe("entry-slots domain helpers", () => {
  it("parses JSON slots and falls back to legacy day/stage/setTime columns", () => {
    expect(parseEntrySlots("[]", { day: "Viernes", stage: "Main", setTime: "22:00" })).toEqual([
      { day: "Viernes", stage: "Main", setTime: "22:00" },
    ]);

    expect(
      parseEntrySlots(
        JSON.stringify([
          { day: "Viernes", stage: "Main", setTime: "22:00" },
          { day: "Sábado", stage: "Club", setTime: "02:30" },
        ]),
      ),
    ).toEqual([
      { day: "Viernes", stage: "Main", setTime: "22:00" },
      { day: "Sábado", stage: "Club", setTime: "02:30" },
    ]);
  });

  it("merges slots without duplicating exact matches, enriches partial slots, and preserves distinct sets", () => {
    const partial = [{ day: "Viernes", stage: null, setTime: null }];
    const enriched = mergeEntrySlots(partial, [
      { day: "Viernes", stage: "Main", setTime: "22:00" },
      { day: "Viernes", stage: "Club", setTime: "02:00" },
      { day: "Viernes", stage: "Main", setTime: "22:00" },
    ]);
    expect(enriched).toEqual([
      { day: "Viernes", stage: "Main", setTime: "22:00" },
      { day: "Viernes", stage: "Club", setTime: "02:00" },
    ]);
  });

  it("keeps primary columns synced with slots[0] on serializeEntrySlots", () => {
    const serialized = serializeEntrySlots([
      { day: "Viernes", stage: "Main", setTime: "22:00" },
      { day: "Sábado", stage: "Club", setTime: "01:30" },
    ]);
    expect(serialized.day).toBe("Viernes");
    expect(serialized.stage).toBe("Main");
    expect(serialized.setTime).toBe("22:00");
    expect(serialized.slots).toHaveLength(2);
    expect(JSON.parse(serialized.slotsJson)).toHaveLength(2);
  });

  it("distinguishes solo vs collaboration and different subtitles in buildEntryIdentityKey", () => {
    const solo = buildEntryIdentityKey(["a1"], null);
    const soloAgain = buildEntryIdentityKey(["a1"], "");
    const collab = buildEntryIdentityKey(["a1", "a2"], null);
    const djSet = buildEntryIdentityKey(["a1"], "DJ Set");
    const liveSet = buildEntryIdentityKey(["a1"], "Live");

    expect(solo).toBe(soloAgain);
    expect(solo).not.toBe(collab);
    expect(solo).not.toBe(djSet);
    expect(djSet).not.toBe(liveSet);
  });

  it("formats schedule summaries for single and multi-slot entries", () => {
    expect(
      formatEntryScheduleSummary(
        {
          day: "Viernes",
          stage: "Main",
          slots: [
            { day: "Viernes", stage: "Main", setTime: "22:00" },
            { day: "Sábado", stage: "Club", setTime: "02:30" },
          ],
        },
        "TBA",
      ),
    ).toBe("Viernes / Sábado");

    expect(
      formatEntryScheduleSummary(
        {
          day: "Viernes",
          stage: "Main",
          slots: [
            { day: "Viernes", stage: "Main", setTime: "20:00" },
            { day: "Viernes", stage: "Club", setTime: "01:30" },
          ],
        },
        "TBA",
      ),
    ).toBe("Viernes · 20:00, 01:30");
  });

  it("preserves two sets on the same day and stage at different times in parseRawLineup", () => {
    const parsed = parseRawLineup(
      "Four Tet | Viernes | Main | 19:00\nFour Tet | Viernes | Main | 23:30",
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.setTime).toBe("19:00");
    expect(parsed[1]?.setTime).toBe("23:30");
  });

  it("expands multi-slot entries across days and detects clashes per slot in joint agenda", () => {
    const table = buildComparisonMatrix({
      edition: {
        id: "ed1",
        slug: "fest-2026",
        year: 2026,
        location: "Madrid",
        startDate: null,
        endDate: null,
        festivalId: "f1",
        brandSlug: "fest",
        name: "Fest",
      },
      participants: [
        {
          user: { id: "u1", username: "ana", displayName: "Ana", avatarPath: null },
          isViewer: true,
          ratingsVisible: true,
          artistRatings: new Map(),
          entryStates: new Map([
            ["e1", { preRating: 5, status: "RATED", liveRating: null }],
            ["e2", { preRating: 4, status: "RATED", liveRating: null }],
          ]),
        },
      ],
      entries: [
        {
          id: "e1",
          billingName: "Four Tet",
          subtitle: null,
          day: "Viernes",
          stage: "Main",
          setTime: "22:00",
          slots: [
            { day: "Viernes", stage: "Main", setTime: "22:00" },
            { day: "Sábado", stage: "Club", setTime: "02:00" },
          ],
          sortOrder: 0,
          artists: [{ id: "a1", name: "Four Tet", imagePath: null }],
        },
        {
          id: "e2",
          billingName: "Bicep",
          subtitle: null,
          day: "Sábado",
          stage: "Main",
          setTime: "02:15",
          slots: [{ day: "Sábado", stage: "Main", setTime: "02:15" }],
          sortOrder: 1,
          artists: [{ id: "a2", name: "Bicep", imagePath: null }],
        },
      ],
    });

    const organized = organizeJointAgendaEntries({
      comparisonRows: table.rows,
      storedItems: [
        { entryId: "e1", note: "", addedById: "u1", createdAtIso: "2026-06-01T10:00:00.000Z" },
        { entryId: "e2", note: "", addedById: "u1", createdAtIso: "2026-06-01T10:00:00.000Z" },
      ],
    });

    // Four Tet appears twice (Friday & Saturday), Bicep once (Saturday)
    expect(organized.items).toHaveLength(3);
    expect(organized.days.map((d) => d.day)).toEqual(["Viernes", "Sábado"]);
    expect(organized.days[0]?.items).toHaveLength(1);
    expect(organized.days[0]?.items[0]?.slotIndex).toBe(0);
    expect(organized.days[0]?.items[0]?.slotCount).toBe(2);
    expect(organized.days[0]?.items[0]?.hasClash).toBe(false);

    expect(organized.days[1]?.items).toHaveLength(2);
    const saturdayFourTet = organized.days[1]?.items.find((item) => item.entryId === "e1");
    expect(saturdayFourTet?.slotIndex).toBe(1);
    expect(saturdayFourTet?.slotCount).toBe(2);
    expect(saturdayFourTet?.hasClash).toBe(true);
    expect(organized.conflicts).toHaveLength(1);
    expect(organized.conflicts[0]?.day).toBe("Sábado");
  });
});
