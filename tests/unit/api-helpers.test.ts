import { describe, expect, it } from "vitest";
import { DomainError } from "@/domain/errors";
import { parseJsonObjectBody } from "@/server/api-helpers";

function jsonRequest(body: string | null, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/test", {
    method: "POST",
    ...(body !== null ? { body } : {}),
    headers,
  });
}

describe("parseJsonObjectBody", () => {
  it("parses a valid JSON object body", async () => {
    const result = await parseJsonObjectBody(jsonRequest('{"name":"KUE","count":3}'));
    expect(result).toEqual({ name: "KUE", count: 3 });
  });

  it("rejects an empty body unless allowEmpty is set", async () => {
    await expect(parseJsonObjectBody(jsonRequest(""))).rejects.toBeInstanceOf(DomainError);
    await expect(parseJsonObjectBody(jsonRequest(null))).rejects.toBeInstanceOf(DomainError);
    await expect(parseJsonObjectBody(jsonRequest("   "), { allowEmpty: true })).resolves.toEqual(
      {},
    );
  });

  it("rejects malformed JSON", async () => {
    await expect(parseJsonObjectBody(jsonRequest("{not json"))).rejects.toBeInstanceOf(DomainError);
  });

  it("rejects non-object payloads (arrays, primitives, null)", async () => {
    await expect(parseJsonObjectBody(jsonRequest("[1,2,3]"))).rejects.toBeInstanceOf(DomainError);
    await expect(parseJsonObjectBody(jsonRequest('"text"'))).rejects.toBeInstanceOf(DomainError);
    await expect(parseJsonObjectBody(jsonRequest("null"))).rejects.toBeInstanceOf(DomainError);
    await expect(parseJsonObjectBody(jsonRequest("42"))).rejects.toBeInstanceOf(DomainError);
  });

  it("rejects oversized bodies declared via Content-Length before reading", async () => {
    const body = JSON.stringify({ data: "x".repeat(2048) });
    const request = new Request("http://localhost/api/test", {
      method: "POST",
      body,
      headers: { "content-length": String(Buffer.byteLength(body)) },
    });
    await expect(parseJsonObjectBody(request, { maxBytes: 1024 })).rejects.toThrow(/tamaño máximo/);
  });

  it("rejects oversized streamed bodies even with a lying Content-Length", async () => {
    const body = JSON.stringify({ data: "x".repeat(2048) });
    const request = new Request("http://localhost/api/test", {
      method: "POST",
      body,
      headers: { "content-length": "10" },
    });
    await expect(parseJsonObjectBody(request, { maxBytes: 1024 })).rejects.toThrow(/tamaño máximo/);
  });

  it("accepts bodies within the custom limit", async () => {
    const body = JSON.stringify({ data: "x".repeat(512) });
    const result = await parseJsonObjectBody(jsonRequest(body), { maxBytes: 1024 });
    expect((result.data as string).length).toBe(512);
  });
});
