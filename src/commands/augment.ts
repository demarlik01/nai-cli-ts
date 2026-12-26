import type { Command } from "commander";
import { clientFor, createRuntimeContext } from "../core/context.js";
import { ValidationError } from "../core/errors.js";
import { parseInteger } from "../core/options.js";
import { derivedBase, imageItems, prepareOutputDir, saveImage } from "../core/output.js";
import { loadImageFile, readImageDimensions } from "../io/image.js";
import { ENDPOINTS } from "../novelai/endpoints.js";
import { parseImageResponse } from "../novelai/response.js";

const tools = [
  "bg-removal",
  "lineart",
  "sketch",
  "colorize",
  "emotion",
  "declutter",
  "declutter-keep-bubbles",
];

interface AugmentOptions {
  image: string;
  defry?: number;
  prompt?: string;
  emotion?: string;
  out?: string;
  dryRun?: boolean;
}

function toolParameters(tool: string, opts: AugmentOptions) {
  if (!tools.includes(tool)) throw new ValidationError(`Choose a tool from ${tools.join(", ")}.`);
  if (tool !== "emotion" && opts.emotion !== undefined)
    throw new ValidationError("--emotion requires the emotion tool.");
  if (tool !== "emotion" && tool !== "colorize") {
    if (opts.defry !== undefined || opts.prompt !== undefined)
      throw new ValidationError("--prompt and --defry require emotion or colorize.");
    return {};
  }
  const defry = opts.defry ?? 0;
  if (defry < 0 || defry > 5) throw new ValidationError("--defry must be between 0 and 5.");
  let prompt = opts.prompt ?? "";
  if (tool === "emotion") {
    const mood = opts.emotion?.trim().toLowerCase();
    if (!mood || /[;\r\n]/.test(mood))
      throw new ValidationError("Supply --emotion with a single expression such as happy.");
    prompt = `${mood};;${prompt}`;
  }
  return { prompt, defry };
}

export function registerAugmentCommand(program: Command) {
  program
    .command("augment")
    .description("Apply a Director Tool (may consume Anlas)")
    .argument("<tool>", tools.join(" | "))
    .requiredOption("--image <path>", "Source PNG, JPEG or WebP")
    .option("--emotion <name>", "Expression for emotion, e.g. happy")
    .option("--prompt <text>", "Extra tags for colorize or emotion")
    .option("--defry <integer>", "Colorize or emotion adjustment (0–5)", parseInteger)
    .option("--out <dir>", "Output directory")
    .option("--dry-run", "Validate without uploading the image")
    .action(async (tool: string, opts: AugmentOptions, command: Command) => {
      const extra = toolParameters(tool, opts);
      const { config, debug } = command.optsWithGlobals();
      const context = await createRuntimeContext({ configPath: config, debug });
      const dir = opts.out ?? context.config.defaultOutputDir;
      const base = derivedBase(dir, opts.image, tool);
      const bytes = await loadImageFile(opts.image);
      const request = { req_type: tool, ...readImageDimensions(bytes), ...extra };
      if (tool === "bg-removal") {
        console.error("Director Tools background removal can incur a separate Anlas charge.");
      }
      if (opts.dryRun) return void console.log(JSON.stringify(request, null, 2));
      await prepareOutputDir(dir);
      const response = await clientFor(context).postJson(ENDPOINTS.augmentImage.path, {
        ...request,
        image: bytes.toString("base64"),
      });
      const items = imageItems(await parseImageResponse(response));
      for (const [index, { image, extension }] of items.entries()) {
        const name = items.length === 1 ? base : `${base}-${index + 1}`;
        const result = await saveImage(name, extension, image);
        console.log(result.imagePath);
      }
    });
}
