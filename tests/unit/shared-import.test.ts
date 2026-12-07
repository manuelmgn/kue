import { describe, expect, it } from "vitest";
import { resolveSharedImport, SHARED_IMPORT_TEXT_LIMIT } from "@/domain/shared-import";

describe("shared import (Web Share Target)", () => {
  it("returns null when nothing useful was shared", () => {
    expect(resolveSharedImport(undefined)).toBeNull();
    expect(resolveSharedImport(null)).toBeNull();
    expect(resolveSharedImport({})).toBeNull();
    expect(resolveSharedImport({ title: "   ", text: "\n", url: "" })).toBeNull();
  });

  it("combines the shared title and text", () => {
    expect(
      resolveSharedImport({
        title: "Lineup 2026",
        text: "Ana Frango Elétrico\r\nBIG|BRAVE",
      }),
    ).toEqual({
      text: "Lineup 2026\nAna Frango Elétrico\nBIG|BRAVE",
      url: "",
    });
  });

  it("keeps explicit http(s) URLs and rejects unsafe schemes", () => {
    expect(resolveSharedImport({ url: "https://kue.example/lineup" })).toEqual({
      text: "",
      url: "https://kue.example/lineup",
    });
    expect(resolveSharedImport({ url: "javascript:alert(1)" })).toBeNull();
  });

  it("extracts a URL from the shared text and removes it from the body", () => {
    expect(
      resolveSharedImport({
        text: "https://example.com/festival Ana Frango Elétrico",
      }),
    ).toEqual({
      text: "Ana Frango Elétrico",
      url: "https://example.com/festival",
    });
  });

  it("prefers the explicit url param over a URL found in the text", () => {
    expect(
      resolveSharedImport({
        text: "https://wrong.example/show",
        url: "https://right.example/show",
      }),
    ).toEqual({
      text: "https://wrong.example/show",
      url: "https://right.example/show",
    });
  });

  it("caps oversized shared text", () => {
    const resolved = resolveSharedImport({ text: "a".repeat(SHARED_IMPORT_TEXT_LIMIT + 500) });
    expect(resolved?.text).toHaveLength(SHARED_IMPORT_TEXT_LIMIT);
  });
});
