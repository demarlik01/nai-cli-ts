import path from "node:path";
import type { Command } from "commander";
import { createRuntimeContext, clientFor } from "../core/context.js";
import { parseNumber } from "../core/options.js";
import { ValidationError } from "../core/errors.js";
import { imageItems, prepareOutputDir, saveImage } from "../core/output.js";
import { loadImageFile, readImageDimensions } from "../io/image.js";
import { ENDPOINTS } from "../novelai/endpoints.js";
import { buildUpscalePayload } from "../novelai/payload/upscale.js";
import { parseImageResponse } from "../novelai/response.js";

export function registerUpscaleCommand(program: Command): void {
  program
    .command("upscale")
    .description("Upscale an image using the model's native factor")
    .requiredOption("--image <path>", "Input image")
    .option("--model <id>", "Upscaler model", "nai-diffusion-5-curated")
    .option("--blur <number>", "Declared blur sigma", parseNumber, 0)
    .option("--scale <number>", "Removed by the API (omit this option)")
    .option("--out <dir>", "Output directory")
    .option("--dry-run", "Preview without uploading the image")
    .action(async (options, command: Command) => {
      if (options.scale !== undefined) {
        throw new ValidationError("The new upscaler selects its own factor. Remove --scale.");
      }
      const { config, debug } = command.optsWithGlobals();
      const context = await createRuntimeContext({ configPath: config, debug });
      const bytes = await loadImageFile(options.image);
      const dimensions = readImageDimensions(bytes);
      const payload = buildUpscalePayload({
        image: bytes.toString("base64"),
        model: options.model,
        blur: options.blur,
      });
      if (options.dryRun) {
        console.log(JSON.stringify({ ...payload, image: dimensions }, null, 2));
        return;
      }
      const dir = options.out ?? context.config.defaultOutputDir;
      await prepareOutputDir(dir);
      const response = await clientFor(context).postJson(ENDPOINTS.upscale.path, payload);
      const items = imageItems(await parseImageResponse(response));
      for (const { image, extension } of items) {
        let base = `${path.parse(options.image).name}-upscale`;
        try {
          const { width, height } = readImageDimensions(image);
          base += `-${width}x${height}`;
        } catch {
          context.logger.debug("Could not read upscaled dimensions. Saving without size suffix.");
        }
        const result = await saveImage(path.join(dir, base), extension, image);
        console.log(result.imagePath);
      }
    });
}
