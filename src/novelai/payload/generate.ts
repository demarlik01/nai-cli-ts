import type {
  GenerateImageRequestEnvelope,
  GenerateRequestParameters,
  ReferenceParameters,
} from "../../types/api.js";
import type { ModelId, SamplerId } from "../models.js";
import { inpaintId, MODEL_PROFILES } from "../models.js";

export interface Character {
  prompt: string;
  negative?: string | undefined;
  x?: number | undefined;
  y?: number | undefined;
}

export interface BuildGeneratePayloadInput {
  stream?: boolean | undefined;
  references?: ReferenceParameters;
  model: ModelId;
  prompt: string;
  negativePrompt?: string | undefined;
  sampler: SamplerId;
  width: number;
  height: number;
  steps: number;
  scale: number;
  seed: number;
  nSamples?: number | undefined;
  characters?: Character[] | undefined;
  transparent?: boolean | undefined;
  format?: "png" | "webp" | undefined;
  cfgRescale?: number | undefined;
}

export interface BuildImg2ImgPayloadInput extends BuildGeneratePayloadInput {
  image: string;
  strength: number;
  noise: number;
}

export interface BuildInpaintPayloadInput extends BuildGeneratePayloadInput {
  image: string;
  mask: string;
  strength: number;
}

function buildBaseParameters(input: BuildGeneratePayloadInput): GenerateRequestParameters {
  const profile = MODEL_PROFILES[input.model];
  const parameters: GenerateRequestParameters = {
    ...input.references,
    prompt: input.prompt,
    width: input.width,
    height: input.height,
    steps: input.steps,
    scale: input.scale,
    sampler: input.sampler,
    seed: input.seed,
    n_samples: input.nSamples ?? 1,
  };
  if (input.stream) parameters.stream = "sse";
  if (input.format) parameters.image_format = input.format;
  if (input.cfgRescale !== undefined) parameters.cfg_rescale = input.cfgRescale;
  if (input.negativePrompt?.trim()) parameters.negative_prompt = input.negativePrompt;
  if (profile.paramsVersion === 4) {
    parameters.params_version = profile.paramsVersion;
    parameters.noise_schedule = "karras";
    if (input.transparent) {
      parameters.straight_alpha = true;
      parameters.tag_hint_transparent_background = true;
    }
  }
  if (profile.maxCharacters) {
    const chars = input.characters ?? [];
    const captions = (negative: boolean) =>
      chars.map((c) => ({
        char_caption: negative ? (c.negative ?? "") : c.prompt,
        centers: [{ x: c.x ?? 0.5, y: c.y ?? 0.5 }],
      }));
    parameters.v4_prompt = {
      caption: { base_caption: input.prompt, char_captions: captions(false) },
      use_coords: chars.some((c) => c.x !== undefined),
      use_order: true,
    };
    parameters.v4_negative_prompt = {
      caption: { base_caption: input.negativePrompt?.trim() ?? "", char_captions: captions(true) },
    };
  }
  return parameters;
}

export function buildGeneratePayload(
  input: BuildGeneratePayloadInput,
): GenerateImageRequestEnvelope {
  return {
    input: input.prompt,
    model: input.model,
    action: "generate",
    parameters: buildBaseParameters(input),
  };
}

export function buildImg2ImgPayload(input: BuildImg2ImgPayloadInput): GenerateImageRequestEnvelope {
  return {
    input: input.prompt,
    model: input.model,
    action: "img2img",
    parameters: {
      ...buildBaseParameters(input),
      image: input.image,
      strength: input.strength,
      noise: input.noise,
    },
  };
}

export function buildInpaintPayload(input: BuildInpaintPayloadInput): GenerateImageRequestEnvelope {
  const parameters = buildBaseParameters(input);
  if (MODEL_PROFILES[input.model].maxCharacters) {
    parameters.img2img = { strength: input.strength, color_correct: true };
    parameters.noise = 0;
  }
  return {
    input: input.prompt,
    model: inpaintId(input.model),
    action: "infill",
    parameters: { ...parameters, image: input.image, mask: input.mask, strength: input.strength },
  };
}
