import { z } from "zod";

export const MODEL_IDS = [
  "nai-diffusion-5-full",
  "nai-diffusion-5-full-medium",
  "nai-diffusion-5-curated",
  "nai-diffusion-4-5-curated",
  "nai-diffusion-4-5-full",
  "nai-diffusion-4-full",
  "nai-diffusion-4-curated",
  "nai-diffusion-3",
  "nai-diffusion-3-inpainting",
  "nai-diffusion-furry-3",
  "nai-diffusion-2",
  "nai-diffusion",
  "safe-diffusion",
] as const;

export type ModelId = (typeof MODEL_IDS)[number];
export const MODEL_ALIASES = new Map<string, ModelId>([
  ["v5-full", "nai-diffusion-5-full"],
  ["v5-curated", "nai-diffusion-5-curated"],
  ["v5-full-medium", "nai-diffusion-5-full-medium"],
]);

export const modelIdSchema = z.preprocess(
  (value) => (typeof value === "string" ? (MODEL_ALIASES.get(value) ?? value) : value),
  z.enum(MODEL_IDS),
);
export const effortSchema = z.enum(["medium", "high"]);
export const imageFormatSchema = z.enum(["png", "webp"]);

export const SAMPLER_IDS = [
  "k_euler",
  "k_euler_ancestral",
  "k_dpmpp_2s_ancestral",
  "k_dpmpp_2m",
  "k_dpmpp_sde",
  "ddim",
] as const;
export type SamplerId = (typeof SAMPLER_IDS)[number];
export const samplerIdSchema = z.enum(SAMPLER_IDS);

export const DEFAULT_MODEL: ModelId = "nai-diffusion-4-5-curated";
export const DEFAULT_SAMPLER: SamplerId = "k_euler_ancestral";

export function referenceCapabilities(model: ModelId) {
  const v45 = model.startsWith("nai-diffusion-4-5-");
  const v5 = model.startsWith("nai-diffusion-5-") && !MODEL_PROFILES[model].medium;
  return {
    preciseReferences: v5 ? 8 : v45 ? 4 : 0,
    encodedVibes: model.startsWith("nai-diffusion-4-"),
  };
}

const legacy = { paramsVersion: 3, maxCharacters: 0, alpha: false, steps: 28, scale: 5, medium: false };
const v4 = { ...legacy, maxCharacters: 6 };
const v5 = { paramsVersion: 4, maxCharacters: 22, alpha: true, steps: 23, scale: 7, medium: false };
export const MODEL_PROFILES = {
  "nai-diffusion-5-full": v5,
  "nai-diffusion-5-full-medium": { ...v5, medium: true, steps: 14 },
  "nai-diffusion-5-curated": v5,
  "nai-diffusion-4-5-curated": v4,
  "nai-diffusion-4-5-full": v4,
  "nai-diffusion-4-full": v4,
  "nai-diffusion-4-curated": v4,
  "nai-diffusion-3": legacy,
  "nai-diffusion-3-inpainting": legacy,
  "nai-diffusion-furry-3": legacy,
  "nai-diffusion-2": legacy,
  "nai-diffusion": legacy,
  "safe-diffusion": legacy,
} satisfies Record<ModelId, typeof legacy>;

// Curated currently uses the V4.5 Curated inpainting pipeline, including its limits.
export function inpaintBase(model: ModelId): ModelId {
  return model === "nai-diffusion-5-curated" ? "nai-diffusion-4-5-curated" : model;
}

export function inpaintId(model: ModelId): string {
  if (model === "nai-diffusion-3-inpainting") return model;
  return `${inpaintBase(model)}-inpainting`;
}

export function getGenerationConstraints(model: ModelId) {
  const medium = MODEL_PROFILES[model].medium;
  return {
    widthMultiple: 64,
    heightMultiple: 64,
    minWidth: 64,
    maxWidth: 4096,
    minHeight: 64,
    maxHeight: 4096,
    minSteps: medium ? 14 : 1,
    maxSteps: medium ? 14 : 50,
  };
}
