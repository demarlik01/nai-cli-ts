import { createHash } from "node:crypto";
import { open, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import { clientFor, createRuntimeContext } from "../core/context.js";
import { ValidationError } from "../core/errors.js";
import { parseFraction } from "../core/options.js";
import { prepareOutputDir } from "../core/output.js";
import { loadImageFile, readImageDimensions } from "../io/image.js";
import { ENDPOINTS } from "../novelai/endpoints.js";
import { readEncoding, vibeFileSchema, vibeModel } from "../novelai/vibe.js";

export function registerVibeCommand(program: Command) {
  program
    .command("vibe")
    .description("Prepare reusable Vibe Transfer files")
    .command("encode")
    .description("Encode an image once for V4 or V4.5 (costs 2 Anlas)")
    .requiredOption("--image <path>", "Source PNG, JPEG or WebP")
    .option("--model <id>", "Target model (defaults to configured model)")
    .option("--information-extracted <value>", "Amount of detail to encode (0–1)", parseFraction, 1)
    .option("--out <dir>", "Directory for the resulting .vibe.json")
    .option("--dry-run", "Validate without encoding or spending Anlas")
    .action(async (opts, command: Command) => {
      const { config, debug } = command.optsWithGlobals();
      const context = await createRuntimeContext({ configPath: config, debug });
      const model = vibeModel(opts.model ?? context.config.defaultModel);
      const dir = opts.out ?? context.config.defaultOutputDir;
      const bytes = await loadImageFile(opts.image);
      const size = readImageDimensions(bytes);
      const informationExtracted: number = opts.informationExtracted;
      const sourceSha256 = createHash("sha256").update(bytes).digest("hex");
      const output = path.join(
        dir,
        `${model}-${informationExtracted}-${sourceSha256.slice(0, 16)}.vibe.json`,
      );
      const request = { model, information_extracted: informationExtracted };
      if (opts.dryRun)
        return void console.log(JSON.stringify({ ...request, image: size, output }, null, 2));
      await prepareOutputDir(dir);
      // Reserve the result before billing, even if another CLI instance starts at the same time.
      let handle;
      try {
        handle = await open(output, "wx", 0o600);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const cached = await readFile(output, "utf8");
        let file;
        try {
          file = vibeFileSchema.parse(JSON.parse(cached));
        } catch {
          throw new ValidationError(
            `Incomplete or invalid vibe '${output}'. Check 'nai usage' and wait for any running encode before moving the file and retrying.`,
          );
        }
        if (
          file.model !== model ||
          file.informationExtracted !== informationExtracted ||
          file.sourceSha256 !== sourceSha256
        )
          throw new ValidationError("Existing vibe does not match. Check the output directory.");
        console.error("Reusing saved vibe. No request sent.");
        return void console.log(output);
      }
      let saved = false;
      try {
        const client = clientFor(context);
        console.error("Vibe encoding costs 2 Anlas. Reuse the saved file to avoid re-encoding.");
        const response = await client.postJson(
          ENDPOINTS.encodeVibe.path,
          {
            ...request,
            image: bytes.toString("base64"),
          },
          { binary: true },
        );
        const file = {
          format: "nai-cli-vibe-v1",
          model,
          informationExtracted,
          sourceSha256,
          encoding: await readEncoding(response),
        };
        await handle.writeFile(JSON.stringify(file) + "\n");
        saved = true;
      } finally {
        await handle.close();
        if (!saved) await unlink(output);
      }
      console.log(output);
    });
}
