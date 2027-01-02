import { describe, expect, it, vi } from "vitest";
import { createNovelAiClient } from "../../src/novelai/client.js";

describe("NovelAI request safety", () => {
  it("warns about ambiguous POST errors and redacts server echoes", async () => {
    const data = "a".repeat(128);
    const send = vi.fn(async () =>
      Response.json({ message: "secret-token " + data }, { status: 502 }),
    );
    const client = createNovelAiClient({ token: "secret-token", fetchImpl: send });
    const request = client.postJson("/ai/augment-image", { image: data });
    await expect(request).rejects.toThrow(/status unknown/);
    await expect(request).rejects.not.toThrow(/secret-token|aaaaaa/);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each([429, 503, 500])("does not replay a paid POST on %i", async (status) => {
    const send = vi.fn(
      async () => new Response("busy", { status, headers: { "retry-after": "0" } }),
    );
    const client = createNovelAiClient({ token: "mock", fetchImpl: send });
    await expect(client.postJson("/ai/upscale", {})).rejects.toMatchObject({ status });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not replay a POST after losing its connection", async () => {
    const send = vi.fn(async () => {
      throw new TypeError("connection lost");
    });
    const client = createNovelAiClient({ token: "mock", fetchImpl: send });
    await expect(client.postJson("/ai/generate-image", {})).rejects.toThrow(/status unknown/);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps the deadline active while waiting for the response body", async () => {
    const send = vi.fn<typeof fetch>(
      async (_url, options) =>
        new Response(
          new ReadableStream({
            start(controller) {
              options!.signal!.addEventListener("abort", () =>
                controller.error(options!.signal!.reason),
              );
            },
          }),
        ),
    );
    const client = createNovelAiClient({ token: "mock", timeoutMs: 15, fetchImpl: send });
    await expect(client.postJson("/ai/generate-image", {})).rejects.toThrow(/timed out/);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]!.headers).toMatchObject({ Accept: "application/zip" });
  });

  it("retries a read-only GET and returns its full response", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("", { status: 503, headers: { "retry-after": "0" } }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const client = createNovelAiClient({ token: "mock", fetchImpl: send, maxRetries: 1 });
    expect(await (await client.getJson("/user/subscription")).json()).toEqual({ ok: true });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![1]!.headers).toMatchObject({ Accept: "application/json" });
  });
});
