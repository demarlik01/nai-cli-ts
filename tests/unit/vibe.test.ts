import { describe, it, expect } from "vitest";
import { readEncoding } from "../../src/novelai/vibe.js";

describe("encoded vibe responses", () => {
  it.each(["application/binary", "binary/octet-stream", "Application/Octet-Stream; x=y", ""])(
    "accepts raw bytes with header '%s'",
    async (type) => {
      const bytes = Uint8Array.from([0, 29, 22, 255, 53]);
      const response = new Response(bytes, { headers: type ? { "content-type": type } : {} });
      expect(await readEncoding(response)).toBe(Buffer.from(bytes).toString("base64"));
    },
  );
  it.each(["", "{}", "<!doctype html>", "PK\x03\x04"])("rejects bad payloads %#", async (body) => {
    await expect(readEncoding(new Response(Buffer.from(body)))).rejects.toThrow(/binary vibe/);
  });
});
