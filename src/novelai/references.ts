import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { ValidationError } from "../core/errors.js";
import { prepareReference } from "../io/reference.js";
import type { ReferenceParameters } from "../types/api.js";
import type { GenerateCommandOptions } from "../types/commands.js";
import { MODEL_PROFILES, referenceCapabilities, type ModelId } from "./models.js";
import { vibeFileSchema } from "./vibe.js";

const fraction = z.number().min(0).max(1);
const precise = z
  .array(
    z
      .object({
        image: z.string().min(1),
        type: z.enum(["character", "style", "character&style", "outfit"]),
        strength: z.number().min(0).max(5).default(1),
        fidelity: fraction.optional(),
        sameOutfit: z.boolean().optional(),
      })
      .strict(),
  )
  .min(1)
  .max(8);
const vibes = z
  .array(
    z
      .object({
        file: z.string().min(1),
        strength: fraction.default(0.6),
      })
      .strict(),
  )
  .min(1)
  .max(16);

async function jsonFile(file: string) {
  const text = await readFile(file, "utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError(`Invalid JSON in ${file}.`);
  }
}

async function loadPrecise(opts: GenerateCommandOptions) {
  const list = opts.references;
  const input =
    list !== undefined
      ? await jsonFile(list)
      : [
          {
            image: opts.reference,
            type: opts.referenceType ?? "character",
            strength: opts.referenceStrength,
            fidelity: opts.fidelity,
          },
        ];
  const parsed = precise.safeParse(input);
  if (!parsed.success)
    throw new ValidationError(
      "Expected 1–8 references with image, type (character, style, character&style or outfit), optional strength (0–5), fidelity (0–1) or sameOutfit (boolean).",
    );
  const dir = list !== undefined ? path.dirname(list) : ".";
  return parsed.data.map((r) => ({ ...r, image: path.resolve(dir, r.image) }));
}

function caption(ref: z.infer<typeof precise>[number], v5: boolean) {
  if (!v5 && (ref.type === "outfit" || ref.sameOutfit !== undefined || ref.strength > 1))
    throw new ValidationError(
      "V4.5 requires strength 0–1 and does not support outfit or sameOutfit.",
    );
  if (v5 && ref.fidelity !== undefined)
    throw new ValidationError("Fidelity is only available on V4.5.");
  if (ref.sameOutfit !== undefined && ref.type !== "character" && ref.type !== "character&style")
    throw new ValidationError("sameOutfit requires character or character&style.");
  if (ref.type === "outfit") return "costume";
  if (ref.type === "character" && ref.sameOutfit) return "character_mainoutfit";
  if (ref.type === "character&style" && ref.sameOutfit === false)
    return "character&style_anyoutfit";
  return ref.type;
}

async function loadVibes(opts: GenerateCommandOptions) {
  const list = opts.vibes;
  const input =
    list !== undefined ? await jsonFile(list) : [{ file: opts.vibe, strength: opts.vibeStrength }];
  const parsed = vibes.safeParse(input);
  if (!parsed.success)
    throw new ValidationError("Expected 1–16 vibes with file and optional strength (0–1).");
  const dir = list !== undefined ? path.dirname(list) : ".";
  return Promise.all(
    parsed.data.map(async ({ file, strength }) => {
      const result = vibeFileSchema.safeParse(await jsonFile(path.resolve(dir, file)));
      if (!result.success)
        throw new ValidationError("Expected a .vibe.json file created by 'nai vibe encode'.");
      return { ...result.data, strength };
    }),
  );
}

// Keep file reads and image conversions outside the per-prompt loop.
export async function loadReferences(opts: GenerateCommandOptions) {
  const hasRef = opts.references !== undefined || opts.reference !== undefined;
  const hasVibe = opts.vibes !== undefined || opts.vibe !== undefined;
  if (hasRef && hasVibe)
    throw new ValidationError("Precise Reference and Vibe Transfer are incompatible.");
  if (opts.reference !== undefined && opts.references !== undefined)
    throw new ValidationError("Choose --reference or --references.");
  if (
    opts.reference === undefined &&
    [opts.referenceType, opts.referenceStrength, opts.fidelity].some((x) => x !== undefined)
  )
    throw new ValidationError("Single reference settings require --reference.");
  if (opts.vibe !== undefined && opts.vibes !== undefined)
    throw new ValidationError("Choose --vibe or --vibes.");
  if (opts.vibeStrength !== undefined && opts.vibe === undefined)
    throw new ValidationError("--vibe-strength requires --vibe.");

  const refs = hasRef ? await loadPrecise(opts) : [];
  const encoded = hasVibe ? await loadVibes(opts) : [];
  const images = new Map<string, Promise<string>>();
  return async (model: ModelId, infill: boolean): Promise<ReferenceParameters> => {
    const capabilities = referenceCapabilities(model);
    if (encoded.length) {
      if (!capabilities.encodedVibes || encoded.some((v) => v.model !== model))
        throw new ValidationError("Use V4 or V4.5 with vibes encoded for the selected model.");
      return {
        reference_image_multiple: encoded.map((v) => v.encoding),
        reference_information_extracted_multiple: encoded.map((v) => v.informationExtracted),
        reference_strength_multiple: encoded.map((v) => v.strength),
      };
    }
    if (!refs.length) return {};
    const v5 = MODEL_PROFILES[model].paramsVersion === 4;
    if (!capabilities.preciseReferences || (v5 && infill))
      throw new ValidationError(
        "Precise Reference requires V4.5 or V5 without Medium or native V5 inpainting.",
      );
    if (refs.length > capabilities.preciseReferences)
      throw new ValidationError(
        `Use up to ${capabilities.preciseReferences} references on ${model}.`,
      );
    const descriptions = refs.map((r) => ({
      caption: { base_caption: caption(r, v5), char_captions: [] },
    }));
    const prepared = [];
    for (const { image } of refs) {
      const key = `${v5}:${image}`;
      if (!images.has(key)) images.set(key, prepareReference(image, v5));
      prepared.push(await images.get(key)!);
    }
    return {
      director_reference_images: prepared,
      director_reference_descriptions: descriptions,
      director_reference_strength_values: refs.map((r) => r.strength),
      director_reference_secondary_strength_values: refs.map((r) => 1 - (r.fidelity ?? 1)),
      director_reference_information_extracted: refs.map(() => 1),
    };
  };
}

export function referenceCost(params: ReferenceParameters): string {
  const refs = params.director_reference_descriptions;
  if (refs)
    return `Precise Reference (${refs.map((r) => r.caption.base_caption).join(", ")}), +${5 * refs.length} Anlas/image`;
  const count = params.reference_image_multiple?.length ?? 0;
  if (count) return `${count} encoded vibe(s), +${Math.max(0, count - 4) * 2} Anlas/image`;
  return "";
}
