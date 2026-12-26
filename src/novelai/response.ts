import { ValidationError } from "../core/errors.js";
import { unzipBuffer } from "../io/zip.js";
import { detectImageMime } from "../io/image.js";
import type { NormalizedNovelAiResponse, ParsedZipFile } from "../types/api.js";

function looksLikeZip(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

function isLikelyJson(buffer: Buffer): boolean {
  const text = buffer.toString("utf8").trimStart();
  return text.startsWith("{") || text.startsWith("[");
}

function parseJsonBuffer(buffer: Buffer): unknown {
  const text = buffer.toString("utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new ValidationError("Response body looked like JSON but could not be parsed.", {
      cause: error,
    });
  }
}

function splitZipFiles(entries: ParsedZipFile[]): {
  images: ParsedZipFile[];
  metadataFiles: ParsedZipFile[];
} {
  const images: ParsedZipFile[] = [];
  const metadataFiles: ParsedZipFile[] = [];

  for (const entry of entries) {
    const mime = detectImageMime(entry.data);
    if (mime === "image/png" || mime === "image/webp") {
      const name = entry.name.replace(/\.(png|webp)$/i, "") + "." + mime.slice(6);
      images.push({ name, data: entry.data });
    } else {
      metadataFiles.push(entry);
    }
  }

  images.sort((a, b) => a.name.localeCompare(b.name));
  metadataFiles.sort((a, b) => a.name.localeCompare(b.name));

  return { images, metadataFiles };
}

export async function parseNovelAiResponse(response: Response): Promise<NormalizedNovelAiResponse> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const raw = Buffer.from(await response.arrayBuffer());

  if (contentType.includes("application/json") || isLikelyJson(raw.subarray(0, 128))) {
    return {
      kind: "json",
      data: parseJsonBuffer(raw),
    };
  }

  if (contentType.includes("application/zip") || looksLikeZip(raw)) {
    const entries = unzipBuffer(raw);
    const { images, metadataFiles } = splitZipFiles(entries);

    return {
      kind: "zip",
      images,
      metadataFiles,
    };
  }

  const mime = detectImageMime(raw);
  if (mime === "image/webp") return { kind: "webp", image: raw };
  if (mime === "image/png") {
    return {
      kind: "png",
      image: raw,
    };
  }

  throw new ValidationError(`Unsupported response type '${contentType || "unknown"}' from NovelAI.`);
}

export type ImageResponse =
  | Exclude<NormalizedNovelAiResponse, { kind: "json" }>
  | { kind: "json"; images: ParsedZipFile[] };

export async function parseImageResponse(response: Response): Promise<ImageResponse> {
  const parsed = await parseNovelAiResponse(response);
  if (parsed.kind === "zip" && !parsed.images.length) {
    throw new ValidationError("No valid images in NovelAI ZIP response.");
  }
  if (parsed.kind !== "json") return parsed;
  const data = parsed.data as { images?: Array<{ image?: string }> } | null;
  if (!Array.isArray(data?.images) || !data.images.length) {
    throw new ValidationError("No images in NovelAI JSON response.");
  }
  const images = data.images.map((entry, i) => {
    if (typeof entry?.image !== "string") throw new ValidationError("Invalid image entry.");
    const bytes = Buffer.from(entry.image, "base64");
    const mime = detectImageMime(bytes);
    if (mime !== "image/png" && mime !== "image/webp") {
      throw new ValidationError("Invalid image data in JSON response.");
    }
    return { name: `image_${i}.${mime.slice(6)}`, data: bytes };
  });
  return { kind: "json", images };
}
