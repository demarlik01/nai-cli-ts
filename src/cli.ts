#!/usr/bin/env node

import { Command, CommanderError } from "commander";
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { registerConfigCommand } from "./commands/config.js";
import { registerAugmentCommand } from "./commands/augment.js";
import { registerVibeCommand } from "./commands/vibe.js";
import { registerGenerateCommand } from "./commands/generate.js";
import { registerEditCommand } from "./commands/edit.js";
import { registerModelsCommand } from "./commands/models.js";
import { registerUsageCommand } from "./commands/usage.js";
import { registerPresetCommand } from "./commands/preset.js";
import { registerSuggestTagsCommand } from "./commands/suggest-tags.js";
import { registerUpscaleCommand } from "./commands/upscale.js";
import { toCliError } from "./core/errors.js";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

export function buildProgram(): Command {
  const program = new Command();

  program
    .name("nai")
    .version(version)
    .description("NovelAI image generation CLI")
    .option("--debug", "Enable debug logging")
    .option("--config <path>", "Path to config.json")
    .showHelpAfterError()
    .exitOverride();

  registerGenerateCommand(program);
  registerModelsCommand(program);
  registerUsageCommand(program);
  registerEditCommand(program, "img2img");
  registerEditCommand(program, "inpaint");
  registerUpscaleCommand(program);
  registerAugmentCommand(program);
  registerVibeCommand(program);
  registerSuggestTagsCommand(program);
  registerPresetCommand(program);
  registerConfigCommand(program);

  return program;
}

function printCliError(error: unknown, debug: boolean): number {
  const cliError = toCliError(error);
  console.error(`[${cliError.code}] ${cliError.message}`);

  if (debug && error instanceof Error && error.stack) {
    console.error(error.stack);
  }

  return cliError.exitCode;
}

export async function main(argv: string[] = process.argv): Promise<number> {
  const program = buildProgram();

  try {
    await program.parseAsync(argv);
    return 0;
  } catch (error) {
    if (error instanceof CommanderError) {
      if (error.code === "commander.helpDisplayed") {
        return 0;
      }
      return error.exitCode;
    }

    const debug = (program.opts() as { debug?: boolean }).debug ?? false;
    return printCliError(error, debug);
  }
}

const runningAsScript =
  process.argv[1] !== undefined &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);

if (runningAsScript) {
  void main().then((exitCode) => {
    process.exitCode = exitCode;
  });
}
