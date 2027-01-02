import { describe, expect, it, vi } from "vitest";
import { createNovelAiClient } from "../../src/novelai/client.js";
import { readImageStream } from "../../src/novelai/stream.js";

const image = "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
const final = `data: {"type":"final","image":"${image}"}\n\n`;
const headers = { "content-type": "text/event-stream; charset=utf-8" };
const endpoint = "/ai/generate-image-stream";

describe("stream transport", () => {
  it.each([final.trimEnd(), final.trimEnd() + "\n", final + "data: malformed\n\n"])(
    "keeps a complete final at EOF %#",
    async (data) => {
      const output = await readImageStream(new Response(data, { headers }), vi.fn());
      expect(Buffer.from(await output.arrayBuffer()).toString("base64")).toBe(image);
    },
  );

  it("returns a completed result without waiting for disconnect or cancellation", async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.from(final));
      },
      cancel,
    });
    const output = await readImageStream(new Response(body, { headers }), vi.fn());
    expect((await output.arrayBuffer()).byteLength).toBe(42);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("allows steady progress past the idle timeout but enforces the overall deadline", async () => {
    vi.useFakeTimers();
    try {
      let ping!: () => void;
      const send = vi.fn<typeof fetch>(
        async (_url, init) =>
          new Response(
            new ReadableStream({
              start(controller) {
                init!.signal!.addEventListener("abort", () =>
                  controller.error(init!.signal!.reason),
                );
                ping = () => controller.enqueue(Buffer.from(": ping\n\n"));
              },
            }),
            { headers },
          ),
      );
      const client = createNovelAiClient({ token: "mock", timeoutMs: 100, fetchImpl: send });
      const result = client.postJson(endpoint, {}, { onProgress: vi.fn() });
      const failure = expect(result).rejects.toThrow(/timed out after 500ms.*status unknown/);
      for (let i = 0; i < 6; i++) {
        await vi.advanceTimersByTimeAsync(80);
        expect(send.mock.calls[0]![1]?.signal?.aborted).toBe(false);
        ping();
      }
      await vi.advanceTimersByTimeAsync(21);
      await failure;
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("delivers progress before the last frame even across UTF-8 and CRLF boundaries", async () => {
    let write!: (text: string) => void;
    let close!: () => void;
    const response = new Response(
      new ReadableStream({
        start(controller) {
          write = (text) => {
            for (const byte of Buffer.from(text)) controller.enqueue(Uint8Array.of(byte));
          };
          close = () => controller.close();
        },
      }),
      { headers },
    );
    let signal!: () => void;
    const progress = new Promise<void>((resolve) => {
      signal = resolve;
    });
    const seen = vi.fn(signal);
    const result = readImageStream(response, seen);
    write(
      ': ping\r\nevent: intermediate\r\ndata: {"step":3,"total_steps":6,\r\ndata: "caption":"사과"}\r\n\r\n',
    );
    await progress;
    expect(seen).toHaveBeenCalledWith(3, 6);
    write(final);
    close();
    expect(Buffer.from(await (await result).arrayBuffer()).toString("base64")).toBe(image);
  });

  it.each([
    'event: error\ndata: {"message":"secret"}\n\n',
    'data: {"type":"intermediate","image":"secret"}\n\n',
    'data: {"type":"final","image":"secret"}\n\n',
    "data: {broken secret\n\n",
    'data: {"type":"error","message":"secret"}\n\n',
    'data: {"type":"final","image":"iVBORw0KGgo="}\n\n',
  ])("never retries or saves an errored or truncated stream %#", async (data) => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(data, { headers }));
    const client = createNovelAiClient({ token: "mock", fetchImpl: send });
    const result = client.postJson(endpoint, {}, { onProgress: vi.fn() });
    await expect(result).rejects.toThrow(/status unknown/);
    await expect(result).rejects.not.toThrow(/secret/);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(["timeout", "abort"])("keeps the signal through body consumption on %s", async (mode) => {
    const abort = new AbortController();
    const send = vi.fn<typeof fetch>(
      async (_url, init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              init!.signal!.addEventListener("abort", () => controller.error(init!.signal!.reason));
            },
          }),
          { headers },
        ),
    );
    const client = createNovelAiClient({ token: "mock", timeoutMs: 30, fetchImpl: send });
    const result = client.postJson(endpoint, {}, { signal: abort.signal, onProgress: vi.fn() });
    if (mode === "abort") abort.abort();
    await expect(result).rejects.toThrow(
      mode === "abort" ? /aborted.*status unknown/ : /timed out.*status unknown/,
    );
    expect(send).toHaveBeenCalledTimes(1);
  });
});
