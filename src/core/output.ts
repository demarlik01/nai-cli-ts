import { access, constants, mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { ValidationError } from "./errors.js";
import { renderTemplate } from "./template.js";
import type { GenerateImageRequestEnvelope } from "../types/api.js";
import type { ImageResponse } from "../novelai/response.js";

export interface WriteGenerationOutputOptions {
  outputDir: string;
  model: string;
  seed: number;
  prompt: string;
  negativePrompt?: string | undefined;
  requestPayload: GenerateImageRequestEnvelope;
  response: ImageResponse;
  now?: (() => Date) | undefined;
  outputTemplate?: string | undefined;
  sampler?: string | undefined;
  index?: number | undefined;
}

export interface OutputArtifact {
  imagePath: string;
  metadataPath: string;
}

export async function prepareOutputDir(dir: string) {
  await mkdir(dir, { recursive: true });
  await access(dir, constants.W_OK | constants.X_OK);
}

export function publicRequest(payload: GenerateImageRequestEnvelope) {
  const { image, mask, director_reference_images, reference_image_multiple, ...parameters } =
    payload.parameters;
  return { ...payload, parameters };
}

export function derivedBase(dir: string, source: string, suffix: string) {
  const base = `${path.parse(source).name}-${suffix}`;
  if (Buffer.byteLength(base) > 210)
    throw new ValidationError("Input filename too long. Shorten it before uploading.");
  return path.join(dir, base);
}

export function imageItems(response: ImageResponse) {
  if ("image" in response) {
    return [{ image: response.image, extension: `.${response.kind}` }];
  }
  if (!response.images.length) throw new ValidationError("NovelAI ZIP contained no images.");
  return response.images.map(({ name, data }) => ({
    image: data,
    extension: path.extname(name).toLowerCase(),
  }));
}

async function reserve(file: string) {
  try {
    return await open(file, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return null;
    throw error;
  }
}

// Reserve both paths before writing. A concurrent process can never replace either one.
export async function saveImage(base: string, extension: string, image: Buffer, metadata?: string) {
  for (let i = 0; ; i++) {
    const name = i ? `${base}-${i}` : base;
    const imagePath = name + extension;
    const metadataPath = name + ".json";
    const file = await reserve(imagePath);
    if (!file) continue;
    let sidecar;
    let complete = false;
    try {
      if (metadata !== undefined) {
        sidecar = await reserve(metadataPath);
        if (!sidecar) continue;
        await sidecar.writeFile(metadata);
      }
      await file.writeFile(image);
      complete = true;
      return { imagePath, metadataPath };
    } finally {
      await file.close();
      await sidecar?.close();
      if (!complete) {
        await unlink(imagePath);
        if (sidecar) await unlink(metadataPath);
      }
    }
  }
}

export function outputBase(
  options: Pick<
    WriteGenerationOutputOptions,
    "model" | "seed" | "prompt" | "outputTemplate" | "sampler" | "index"
  >,
  index: number,
  now: Date,
): string {
  const { model, prompt, seed } = options;
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("");
  const base =
    options.outputTemplate !== undefined
      ? renderTemplate(options.outputTemplate, {
          date,
          model,
          prompt,
          seed: String(seed),
          index: String(options.index ?? index),
          sampler: options.sampler,
        }).replace(/\.(png|jpe?g|webp)$/i, "")
      : `${model}-seed-${seed}-img-${String(index + 1).padStart(2, "0")}`;
  if (!base.trim() || /[\\/\0]/.test(base) || base === "." || base === "..") {
    throw new ValidationError(
      "Output template must render a filename without directory components.",
    );
  }
  if (Buffer.byteLength(base) > 240) {
    throw new ValidationError("Rendered filename exceeds 240 bytes. Shorten --output-template.");
  }
  return base;
}

export async function writeGenerationOutput(options: WriteGenerationOutputOptions) {
  const { outputDir, model, prompt, seed } = options;
  await mkdir(outputDir, { recursive: true });
  const artifacts: OutputArtifact[] = [];
  for (const [index, item] of imageItems(options.response).entries()) {
    const now = (options.now ?? (() => new Date()))();
    const base = outputBase(options, index, now);
    const metadata = {
      generatedAt: now.toISOString(),
      model,
      seed,
      imageIndex: index + 1,
      prompt,
      negativePrompt: options.negativePrompt ?? null,
      request: publicRequest(options.requestPayload),
      responseKind: options.response.kind,
    };
    artifacts.push(
      await saveImage(
        path.join(outputDir, base),
        item.extension,
        item.image,
        JSON.stringify(metadata, null, 2) + "\n",
      ),
    );
  }
  return { outputDir, artifacts };
}
