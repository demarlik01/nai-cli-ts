import { z } from "zod";
import { ValidationError } from "../core/errors.js";
import { modelIdSchema, referenceCapabilities } from "./models.js";
import { detectImageMime } from "../io/image.js";

// A local encoding is tied to one model and extraction setting. No source image is stored.
export const vibeFileSchema = z
  .object({
    format: z.literal("nai-cli-vibe-v1"),
    model: modelIdSchema,
    informationExtracted: z.number().min(0).max(1),
    sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
    encoding: z
      .string()
      .min(4)
      .refine((value) => Buffer.from(value, "base64").toString("base64") === value),
  })
  .strict();

export function vibeModel(input: string) {
  const model = modelIdSchema.safeParse(input);
  if (!model.success || !referenceCapabilities(model.data).encodedVibes)
    throw new ValidationError("Vibe encoding requires a V4 or V4.5 model.");
  return model.data;
}

export async function readEncoding(response: Response) {
  const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  const bytes = Buffer.from(await response.arrayBuffer());
  const prefix = bytes.subarray(0, 128).toString("utf8").trimStart();
  if (
    /^(?:text\/|image\/)|json|xml|zip/.test(type) ||
    (/^(?:<|\{|\[)/.test(prefix) && !bytes.includes(0)) ||
    !bytes.length ||
    detectImageMime(bytes) !== "application/octet-stream" ||
    bytes.subarray(0, 4).toString("hex") === "504b0304"
  ) {
    throw new ValidationError("Expected a binary vibe encoding. Check usage before retrying.");
  }
  return bytes.toString("base64");
}
