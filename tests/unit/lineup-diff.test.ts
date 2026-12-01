import { describe, expect, it } from "vitest";
import { computeLineupDiff, hasPendingDiffChanges } from "@/domain/lineup-diff";

describe("computeLineupDiff", () => {
  it("detects new entries, fills empty schedule fields, and flags missing entries without deleting", () => {
    const existing = [
      {
        id: "e1",
        billingName: "Mabe Fratti",
        subtitle: null,
        day: null,
        stage: null,
        setTime: null,
        artistNames: ["Mabe Fratti"],
      },
      {
        id: "e2",
        billingName: "William Basinski",
        subtitle: "Disintegration Loops",
        day: "Friday",
        stage: "Amare",
        setTime: "21:00",
        artistNames: ["William Basinski"],
      },
      {
        id: "e3",
        billingName: "Cancelled Act",
        subtitle: null,
        day: null,
        stage: null,
        setTime: null,
        artistNames: ["Cancelled Act"],
      },
    ];

    const incoming = [
      {
        billingName: "Mabe Fratti",
        artistNames: ["Mabe Fratti"],
        subtitle: "live",
        day: "Saturday",
        stage: "Paard",
        setTime: "22:30",
      },
      {
        billingName: "William Basinski",
        artistNames: ["William Basinski"],
        subtitle: "Different Subtitle",
        day: "Sunday",
        stage: "Other Stage",
        setTime: "23:00",
      },
      {
        billingName: "Autechre",
        artistNames: ["Autechre"],
        subtitle: "live AV",
        day: "Friday",
        stage: "Amare",
        setTime: "23:30",
      },
    ];

    const diff = computeLineupDiff(existing, incoming);

    expect(hasPendingDiffChanges(diff)).toBe(true);
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0]?.billingName).toBe("Autechre");

    // Only fills previously empty fields (e1), never overwrites existing values (e2)
    expect(diff.updated).toEqual([
      {
        entryId: "e1",
        billingName: "Mabe Fratti",
        changes: {
          subtitle: "live",
          day: "Saturday",
          stage: "Paard",
          setTime: "22:30",
        },
      },
    ]);

    expect(diff.missing).toEqual([{ entryId: "e3", billingName: "Cancelled Act" }]);
  });

  it("matches collaborations by normalized artist set even when punctuation differs", () => {
    const existing = [
      {
        id: "e1",
        billingName: "Mabe Fratti & Bill Orcutt",
        subtitle: null,
        day: null,
        stage: null,
        setTime: null,
        artistNames: ["Mabe Fratti", "Bill Orcutt"],
      },
    ];

    const incoming = [
      {
        billingName: "Bill Orcutt + Mabe Fratti",
        artistNames: ["Bill Orcutt", "Mabe Fratti"],
        subtitle: null,
        day: "Friday",
        stage: null,
        setTime: null,
      },
    ];

    const diff = computeLineupDiff(existing, incoming);
    expect(diff.added).toHaveLength(0);
    expect(diff.missing).toHaveLength(0);
    expect(diff.updated).toEqual([
      {
        entryId: "e1",
        billingName: "Mabe Fratti & Bill Orcutt",
        changes: { day: "Friday" },
      },
    ]);
  });

  it("matches a single existing entry with filled schedule even when day/stage changed", () => {
    const existing = [
      {
        id: "e1",
        billingName: "William Basinski",
        subtitle: "Disintegration Loops",
        day: "Friday",
        stage: "Amare",
        setTime: "21:00",
        artistNames: ["William Basinski"],
      },
    ];

    const incoming = [
      {
        billingName: "William Basinski",
        artistNames: ["William Basinski"],
        subtitle: "Different Subtitle",
        day: "Sunday",
        stage: "Other Stage",
        setTime: "23:00",
      },
    ];

    const diff = computeLineupDiff(existing, incoming);
    expect(diff.added).toHaveLength(0);
    expect(diff.missing).toHaveLength(0);
    // Existing values are never overwritten, so no update is proposed either
    expect(diff.updated).toHaveLength(0);
  });

  it("does not steal one of several same-artist entries when the schedule differs", () => {
    const existing = [
      {
        id: "e1",
        billingName: "Kali Malone",
        subtitle: null,
        day: "Friday",
        stage: "Grote Kerk",
        setTime: "20:00",
        artistNames: ["Kali Malone"],
      },
      {
        id: "e2",
        billingName: "Kali Malone",
        subtitle: null,
        day: "Saturday",
        stage: "PAARD",
        setTime: "22:00",
        artistNames: ["Kali Malone"],
      },
    ];

    const incoming = [
      {
        billingName: "Kali Malone",
        artistNames: ["Kali Malone"],
        subtitle: null,
        day: "Sunday",
        stage: "Amare",
        setTime: "21:00",
      },
    ];

    const diff = computeLineupDiff(existing, incoming);
    expect(diff.updated).toHaveLength(0);
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0]?.day).toBe("Sunday");
    expect(diff.missing).toEqual([
      { entryId: "e1", billingName: "Kali Malone" },
      { entryId: "e2", billingName: "Kali Malone" },
    ]);
  });

  it("keeps multi-day sets for the same artist in added instead of colliding", () => {
    const existing = [
      {
        id: "e1",
        billingName: "Kali Malone",
        subtitle: null,
        day: "Friday",
        stage: "Grote Kerk",
        setTime: "20:00",
        artistNames: ["Kali Malone"],
      },
    ];

    const incoming = [
      {
        billingName: "Kali Malone",
        artistNames: ["Kali Malone"],
        subtitle: null,
        day: "Friday",
        stage: "Grote Kerk",
        setTime: "20:00",
      },
      {
        billingName: "Kali Malone",
        artistNames: ["Kali Malone"],
        subtitle: "Modular set",
        day: "Sunday",
        stage: "PAARD",
        setTime: "21:30",
      },
    ];

    const diff = computeLineupDiff(existing, incoming);
    expect(diff.updated).toHaveLength(0);
    expect(diff.missing).toHaveLength(0);
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0]?.day).toBe("Sunday");
  });
});
