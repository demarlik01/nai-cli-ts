import { createParser } from "eventsource-parser";
import { detectImageMime } from "../io/image.js";

export type OnProgress = (step: number, total?: number) => void;

// The CLI requests one sample. Only a complete final event is a generation result.
export async function readImageStream(
  response: Response,
  onProgress: OnProgress,
  onChunk?: () => void,
): Promise<Response> {
  if (
    !response.body ||
    !response.headers.get("content-type")?.toLowerCase().includes("text/event-stream")
  ) {
    await response.body?.cancel();
    throw new Error("Expected a NovelAI event stream.");
  }
  let final: Response | undefined;
  let count = 0;
  const parser = createParser({
    maxBufferSize: 32 * 1024 * 1024,
    onError(error) {
      if (error.type === "max-buffer-size-exceeded") throw new Error("Oversized stream event.");
    },
    onEvent({ event, data }) {
      if (final || data === "[DONE]") return;
      let frame;
      try {
        frame = JSON.parse(data);
      } catch {
        throw new Error("Invalid JSON in generation stream.");
      }
      const type = frame?.type ?? event;
      if (event === "error" || type === "error" || frame?.error)
        throw new Error("NovelAI reported a generation stream error.");
      if (type === "intermediate") {
        count++;
        const step = Number.isSafeInteger(frame?.step) ? frame.step : count;
        onProgress(step, Number.isSafeInteger(frame?.total_steps) ? frame.total_steps : undefined);
      }
      if (type !== "final") return;
      if (typeof frame?.image !== "string") throw new Error("Invalid final stream event.");
      const image = Buffer.from(frame.image, "base64");
      const mime = detectImageMime(image);
      const complete =
        mime === "image/png"
          ? image.includes(Buffer.from("0000000049454e44ae426082", "hex"), 33)
          : mime === "image/webp" && image.readUInt32LE(4) + 8 === image.length;
      if (
        !complete ||
        image.toString("base64").replace(/={1,2}$/, "") !== frame.image.replace(/={1,2}$/, "")
      )
        throw new Error("Invalid final stream image.");
      final = new Response(image, { headers: { "Content-Type": mime } });
    },
  });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (!final) {
      const { value, done } = await reader.read();
      if (done) {
        // Some servers close immediately after the last data line.
        parser.feed(decoder.decode() + "\n\n");
        break;
      }
      onChunk?.();
      parser.feed(decoder.decode(value, { stream: true }));
    }
    if (!final) throw new Error("Generation stream ended without a final image.");
    return final;
  } finally {
    // Never let delayed network cleanup discard a completed, paid image.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
