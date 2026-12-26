import type { Command } from "commander";
import { parseFraction } from "../core/options.js";
import { ValidationError } from "../core/errors.js";
import { prepareOutputDir } from "../core/output.js";
import { loadImageFile, readImageDimensions } from "../io/image.js";
import { buildImg2ImgPayload, buildInpaintPayload } from "../novelai/payload/generate.js";
import type { EditCommandOptions } from "../types/commands.js";
import { addGenerationOptions, executeGeneration, generationContext, preview } from "./generation.js";

export function registerEditCommand(program: Command, mode: "img2img" | "inpaint") {
  const infill = mode === "inpaint";
  const command = addGenerationOptions(program.command(mode))
    .description(infill ? "Redraw a masked area" : "Transform an input image")
    .requiredOption("--image <path>", "Input image")
    .requiredOption("--prompt <text>", "Prompt text")
    .requiredOption("--strength <number>", "Transformation strength (0–1)", parseFraction);
  if (infill) command.requiredOption("--mask <path>", "Mask image (white areas are redrawn)");
  else command.requiredOption("--noise <number>", "Noise amount (0–1)", parseFraction);
  command.action(async (options: EditCommandOptions) => {
    const source = await loadImageFile(options.image);
    const size = readImageDimensions(source);
    const { context, prepare, model, outputTemplate } = await generationContext(command, options);
    const params = await prepare(options.prompt, model, { infill, size });
    const base = { ...params, image: source.toString("base64"), strength: options.strength };
    let payload;
    if (infill) {
      const mask = await loadImageFile(options.mask!);
      const dimensions = readImageDimensions(mask);
      if (dimensions.width !== size.width || dimensions.height !== size.height) {
        throw new ValidationError("Source and mask dimensions must match.");
      }
      payload = buildInpaintPayload({ ...base, mask: mask.toString("base64") });
    } else {
      payload = buildImg2ImgPayload({ ...base, noise: options.noise! });
    }
    if (options.dryRun) return preview(payload);
    await prepareOutputDir(params.outputDir);
    await executeGeneration(context, params, payload, outputTemplate);
  });
}
