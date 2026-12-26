export type NovelAiGenerateAction = "generate" | "img2img" | "infill";

export interface V4CharCaption {
  char_caption: string;
  centers: Array<{ x: number; y: number }>;
}

export interface V4Caption {
  base_caption: string;
  char_captions: V4CharCaption[];
}

export interface V4Prompt {
  caption: V4Caption;
  use_coords: boolean;
  use_order: boolean;
}

export interface V4NegativePrompt {
  caption: V4Caption;
}

export interface ReferenceParameters {
  director_reference_images?: string[];
  director_reference_descriptions?: V4NegativePrompt[];
  director_reference_strength_values?: number[];
  director_reference_secondary_strength_values?: number[];
  director_reference_information_extracted?: number[];
  reference_image_multiple?: string[];
  reference_strength_multiple?: number[];
  reference_information_extracted_multiple?: number[];
}

export interface GenerateRequestParameters extends ReferenceParameters {
  stream?: "sse";
  prompt: string;
  negative_prompt?: string;
  width: number;
  height: number;
  steps: number;
  scale: number;
  sampler: string;
  seed: number;
  n_samples: number;
  params_version?: number;
  image_format?: "png" | "webp";
  cfg_rescale?: number;
  straight_alpha?: boolean;
  tag_hint_transparent_background?: boolean;
  noise_schedule?: string;
  img2img?: { strength: number; color_correct: boolean };
  image?: string;
  mask?: string;
  strength?: number;
  noise?: number;
  v4_prompt?: V4Prompt;
  v4_negative_prompt?: V4NegativePrompt;
}

export interface GenerateImageRequestEnvelope {
  input: string;
  model: string;
  action: NovelAiGenerateAction;
  parameters: GenerateRequestParameters;
}

export interface UpscaleRequestPayload {
  image: string;
  model: string;
  declared_blur_sigma: number;
}

export interface SuggestTagsRequestPayload {
  model: string;
  prompt: string;
}

export interface ApiErrorPayload {
  error?: string;
  message?: string;
  detail?: string;
  [key: string]: unknown;
}

export interface ParsedZipFile {
  name: string;
  data: Buffer;
}

export type NormalizedNovelAiResponse =
  | {
      kind: "zip";
      images: ParsedZipFile[];
      metadataFiles: ParsedZipFile[];
    }
  | {
      kind: "png" | "webp";
      image: Buffer;
    }
  | {
      kind: "json";
      data: unknown;
    };
