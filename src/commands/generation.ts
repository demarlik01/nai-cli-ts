import { randomInt } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Command } from "commander";
import { clientFor, createRuntimeContext, type RuntimeContext } from "../core/context.js";
import { ValidationError } from "../core/errors.js";
import { parseFraction, parseInteger, parseNumber } from "../core/options.js";
import { outputBase, publicRequest, writeGenerationOutput } from "../core/output.js";
import { validateGenerateParams, type ValidGenerateParams } from "../core/validate.js";
import {
  DEFAULT_SAMPLER,
  MODEL_PROFILES,
  inpaintBase,
  inpaintId,
  modelIdSchema,
} from "../novelai/models.js";
import { ENDPOINTS } from "../novelai/endpoints.js";
import { loadReferences, referenceCost } from "../novelai/references.js";
import { parseImageResponse } from "../novelai/response.js";
import { loadPreset } from "../preset/store.js";
import type { GenerateCommandOptions } from "../types/commands.js";
import type { GenerateImageRequestEnvelope } from "../types/api.js";

export function addModelOptions(command: Command) {
  return command
    .option("--model <id>", "Model ID or alias (see nai models)")
    .option("--effort <level>", "V5 Full effort (high|medium)")
    .option("--sampler <id>", "Sampler ID")
    .option("--width <pixels>", "Output width", parseInteger)
    .option("--height <pixels>", "Output height", parseInteger)
    .option("--steps <number>", "Sampling steps", parseInteger)
    .option("--scale <number>", "Prompt guidance", parseNumber)
    .option("--cfg-rescale <number>", "Prompt guidance rescale (0–1)", parseFraction)
    .option("--negative <text>", "Negative prompt")
    .option("--transparent", "Request a transparent background (V5)")
    .option("--format <type>", "Image format (png|webp)")
    .option("--out <dir>", "Output directory")
    .option("--output-template <template>", "Output filename template");
}

export function addGenerationOptions(command: Command) {
  return addModelOptions(command)
    .option("--seed <integer>", "Seed", parseInteger)
    .option("--characters <file>", "JSON array of character prompts with optional x,y and negative")
    .option("--text <text>", "Append the final Text: block")
    .option("--preset <name>", "Load saved generation options")
    .option("--stream", "Report live progress on stderr and save the final image")
    .option("--reference <image>", "Precise Reference image (+5 Anlas per image generated)")
    .option("--reference-type <type>", "character (default), style, character&style or outfit")
    .option("--reference-strength <value>", "Strength (0–1 on V4.5, 0–5 on V5)", parseNumber)
    .option("--fidelity <value>", "V4.5 reference fidelity (0–1)", parseFraction)
    .option("--references <json>", "Array of reference settings and image paths")
    .option("--vibe <file>", "File saved by nai vibe encode")
    .option("--vibe-strength <value>", "Encoded vibe strength (0–1, default 0.6)", parseFraction)
    .option("--vibes <json>", "Array of encoded vibe paths and strengths")
    .option("--dry-run", "Validate and print the request without sending it");
}

function resolveModel(modelName: string, effort: string | undefined, infill: boolean) {
  const parsed = modelIdSchema.safeParse(modelName);
  if (!parsed.success) throw new ValidationError(`Unknown model '${modelName}'. See nai models.`);
  let model = parsed.data;
  if (effort !== undefined) {
    if (model !== "nai-diffusion-5-full" && model !== "nai-diffusion-5-full-medium") {
      throw new ValidationError("--effort is only available on V5 Full.");
    }
    if (effort === "medium") model = "nai-diffusion-5-full-medium";
    else if (effort !== "high" || MODEL_PROFILES[model].medium) {
      throw new ValidationError(
        "Select high or medium on v5-full. Check for conflicting model IDs.",
      );
    }
  }
  if (infill && model !== inpaintBase(model)) {
    console.error("V5 Curated inpainting uses V4.5 Curated and its feature limits.");
    model = inpaintBase(model);
  }
  return model;
}

function preparePrompt(
  prompt: string,
  characters: unknown,
  maxCharacters: number,
  opts: { text?: string; transparent?: boolean | undefined },
) {
  const pos = prompt.indexOf("Text:");
  let base = (pos === -1 ? prompt : prompt.slice(0, pos)).trim();
  let chars = characters;
  if (maxCharacters && base.includes("|")) {
    if (chars !== undefined)
      throw new ValidationError("Use either --characters or pipe-separated prompts.");
    const [first, ...parts] = base.split("|");
    base = first!.trim();
    chars = parts.map((part) => ({ prompt: part.trim() }));
  }
  if (!base) throw new ValidationError("Prompt is required.");
  if (opts.text !== undefined && (!opts.text.trim() || pos !== -1)) {
    throw new ValidationError("Use a non-empty --text or a single Text: block.");
  }
  if (opts.transparent) base += ", transparent background, has alpha";
  if (opts.text !== undefined) base += `\nText: ${opts.text}`;
  else if (pos !== -1) base += `\n${prompt.slice(pos)}`;
  return { base, chars };
}

export async function generationContext(command: Command, options: GenerateCommandOptions) {
  const { config, debug } = command.optsWithGlobals();
  const context = await createRuntimeContext({ configPath: config, debug });
  const preset = options.preset ? await loadPreset(options.preset) : undefined;
  const opts = { ...preset, ...options };
  // Model-specific preset defaults must not leak into a different CLI model.
  const effort = options.effort ?? (options.model || options.models ? undefined : preset?.effort);
  const outputDir = options.out ?? preset?.outputDir ?? context.config.defaultOutputDir;
  const outputTemplate = opts.outputTemplate ?? context.config.defaultOutputTemplate;
  let characters: unknown;
  if (options.characters) {
    const data = await readFile(options.characters, "utf8");
    try {
      characters = JSON.parse(data);
    } catch {
      throw new ValidationError("Invalid JSON in --characters file.");
    }
  }

  const references = await loadReferences(options);
  async function prepare(
    prompt: string,
    modelName: string,
    {
      sampler,
      infill = false,
      size,
      index = 0,
    }: {
      sampler?: string | undefined;
      infill?: boolean;
      size?: { width: number; height: number };
      index?: number;
    } = {},
  ) {
    const model = resolveModel(modelName, effort, infill);
    const profile = MODEL_PROFILES[model];
    const { base, chars } = preparePrompt(prompt, characters, profile.maxCharacters, opts);
    const width = opts.width ?? size?.width ?? 1024;
    const height = opts.height ?? size?.height ?? 1024;
    if (infill && size && (size.width !== width || size.height !== height)) {
      throw new ValidationError("Inpaint output dimensions must match the source and mask.");
    }
    const params = validateGenerateParams({
      prompt: base,
      model,
      outputDir,
      characters: chars,
      sampler:
        sampler ??
        opts.sampler ??
        (profile.medium ? DEFAULT_SAMPLER : context.config.defaultSampler),
      negativePrompt: opts.negative,
      format: opts.format,
      transparent: opts.transparent,
      cfgRescale: opts.cfgRescale,
      steps: opts.steps ?? profile.steps,
      scale: opts.scale ?? profile.scale,
      width,
      height,
      seed: opts.seed ?? randomInt(0, 4_294_967_296),
    });
    outputBase(
      { ...params, model: infill ? inpaintId(model) : model, outputTemplate, index },
      0,
      context.now(),
    );
    return { ...params, stream: options.stream, references: await references(model, infill) };
  }
  return {
    context,
    prepare,
    outputTemplate,
    outputDir,
    model: opts.model ?? context.config.defaultModel,
    sampler: opts.sampler,
  };
}

export async function executeGeneration(
  context: RuntimeContext,
  validated: ValidGenerateParams,
  payload: GenerateImageRequestEnvelope,
  outputTemplate: string | undefined,
  index?: number,
) {
  const stream = payload.parameters.stream === "sse";
  const cost = referenceCost(payload.parameters);
  if (cost) console.error(cost);
  if (payload.parameters.reference_image_multiple)
    console.error("NovelAI may embed vibe encodings in the image. Check metadata before sharing.");
  const endpoint = stream ? ENDPOINTS.generateImageStream : ENDPOINTS.generateImage;
  const response = await clientFor(context).postJson(
    endpoint.path,
    payload,
    stream
      ? {
          onProgress: (step, total) =>
            console.error(`[${validated.seed}] Step ${step}/${total ?? validated.steps}`),
        }
      : {},
  );
  const output = await writeGenerationOutput({
    ...validated,
    model: payload.model,
    requestPayload: payload,
    index,
    outputTemplate,
    response: await parseImageResponse(response),
    now: context.now,
  });
  if (stream) console.error(`[${validated.seed}] Final image saved.`);
  for (const artifact of output.artifacts) {
    console.log(artifact.imagePath);
    console.log(artifact.metadataPath);
  }
  return output.artifacts[0]!.imagePath;
}

export function preview(payload: GenerateImageRequestEnvelope) {
  const cost = referenceCost(payload.parameters);
  if (cost) console.error(cost);
  console.log(JSON.stringify(publicRequest(payload), null, 2));
}
