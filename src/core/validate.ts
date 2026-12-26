import { ZodError, z } from "zod";

import { ValidationError } from "./errors.js";
import {
  getGenerationConstraints,
  imageFormatSchema,
  MODEL_PROFILES,
  modelIdSchema,
  samplerIdSchema,
} from "../novelai/models.js";

export const charactersSchema = z
  .array(
    z
      .object({
        prompt: z.string().trim().min(1),
        negative: z.string().trim().optional(),
        x: z.number().min(0).max(1).optional(),
        y: z.number().min(0).max(1).optional(),
      })
      .strict()
      .refine((c) => (c.x === undefined) === (c.y === undefined), "Supply both x and y."),
  )
  .refine(
    (chars) => chars.every((c) => (c.x === undefined) === (chars[0]?.x === undefined)),
    "Provide coordinates for every character or leave all positions automatic.",
  );

export const generateParamsSchema = z
  .object({
    prompt: z.string().trim().min(1, "Prompt is required."),
    negativePrompt: z.string().trim().optional(),
    model: modelIdSchema,
    sampler: samplerIdSchema,
    characters: charactersSchema.optional(),
    transparent: z.boolean().optional(),
    format: imageFormatSchema.optional(),
    cfgRescale: z.number().min(0).max(1).optional(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    steps: z.number().int().positive(),
    scale: z.number().positive(),
    seed: z.number().int().nonnegative().max(4_294_967_295),
    outputDir: z.string().trim().min(1, "Output directory is required."),
  })
  .superRefine((value, refinementContext) => {
    const constraints = getGenerationConstraints(value.model);
    const profile = MODEL_PROFILES[value.model];
    const issue = (key: string, message: string) =>
      refinementContext.addIssue({ code: "custom", path: [key], message });
    if ((value.characters?.length ?? 0) > profile.maxCharacters) {
      issue("characters", `${value.model} supports up to ${profile.maxCharacters} characters.`);
    }
    if (value.transparent && !profile.alpha) issue("transparent", "Requires a V5 model.");
    if (profile.medium) {
      if (value.sampler !== "k_euler_ancestral") issue("sampler", "Medium requires k_euler_ancestral.");
      if (value.negativePrompt || value.characters?.some((c) => c.negative)) {
        issue("negative", "Medium does not support custom negative prompts.");
      }
      if (value.cfgRescale !== undefined) issue("cfgRescale", "Medium does not support CFG rescale.");
    }
    if (value.width * value.height > 3_145_728) {
      issue("width", "Image area must not exceed 3,145,728 pixels.");
    }

    if (value.width % constraints.widthMultiple !== 0) {
      issue("width", `Width must be a multiple of ${constraints.widthMultiple}.`);
    }
    if (value.height % constraints.heightMultiple !== 0) {
      issue("height", `Height must be a multiple of ${constraints.heightMultiple}.`);
    }
    if (value.width < constraints.minWidth || value.width > constraints.maxWidth) {
      issue("width", `Width must be between ${constraints.minWidth} and ${constraints.maxWidth}.`);
    }
    if (value.height < constraints.minHeight || value.height > constraints.maxHeight) {
      issue("height", `Height must be between ${constraints.minHeight} and ${constraints.maxHeight}.`);
    }
    if (value.steps < constraints.minSteps || value.steps > constraints.maxSteps) {
      issue(
        "steps",
        profile.medium
          ? "Medium requires exactly 14 steps."
          : `Steps must be between ${constraints.minSteps} and ${constraints.maxSteps}.`,
      );
    }
  });

export type ValidGenerateParams = z.infer<typeof generateParamsSchema>;

export function validateGenerateParams(input: unknown): ValidGenerateParams {
  try {
    return generateParamsSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      const details = error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      throw new ValidationError(`Invalid generate parameters: ${details}`, {
        cause: error,
      });
    }
    throw error;
  }
}
