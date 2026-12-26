import type { UpscaleRequestPayload } from "../../types/api.js";
import { ValidationError } from "../../core/errors.js";
import { modelIdSchema } from "../models.js";

export function buildUpscalePayload(input: {
  image: string;
  model: string;
  blur: number;
}): UpscaleRequestPayload {
  if (![0, 0.3, 0.35, 0.4, 0.45, 0.5].includes(input.blur)) {
    throw new ValidationError("--blur must be 0, 0.30, 0.35, 0.40, 0.45 or 0.50.");
  }
  return {
    image: input.image,
    model: modelIdSchema.parse(input.model),
    declared_blur_sigma: input.blur,
  };
}
