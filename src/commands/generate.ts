import { createInterface } from "node:readline/promises";
import type { Command } from "commander";
import { ValidationError, CliError } from "../core/errors.js";
import { parseInteger } from "../core/options.js";
import { prepareOutputDir } from "../core/output.js";
import { buildGeneratePayload } from "../novelai/payload/generate.js";
import { referenceCost } from "../novelai/references.js";
import { appendManifest } from "../core/manifest.js";
import {
  buildBatchMatrix,
  loadPromptFile,
  printBatchSummary,
  runWithConcurrency,
  type BatchResult,
} from "../core/batch.js";
import type { GenerateCommandOptions } from "../types/commands.js";
import {
  addGenerationOptions,
  executeGeneration,
  generationContext,
  preview,
} from "./generation.js";

function parseList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function confirmJobs(labels: string[]) {
  if (!process.stdin.isTTY) {
    throw new ValidationError(
      "Batch generation requires interactive confirmation per job. Use --dry-run to preview.",
    );
  }
  const prompts = createInterface({ input: process.stdin, output: process.stderr });
  try {
    for (const label of labels) {
      const answer = await prompts.question(`Generate ${label}? May consume Anlas [y/N] `);
      if (!/^y(es)?$/i.test(answer.trim())) {
        throw new ValidationError("Batch cancelled. No requests sent.");
      }
    }
  } finally {
    prompts.close();
  }
}

export function registerGenerateCommand(program: Command): void {
  addGenerationOptions(program.command("generate"))
    .description("Generate images from text. Multi-job runs require approval for each image.")
    .option("--prompt <text>", "Prompt text")
    .option("--prompts <file>", "Prompt file (one prompt per line)")
    .option("--models <ids>", "Comma-separated model IDs", parseList)
    .option("--samplers <ids>", "Comma-separated sampler IDs", parseList)
    .option("--concurrency <n>", "Concurrent requests after approval", parseInteger)
    .action(async (options: GenerateCommandOptions, command: Command) => {
      const { context, prepare, model, sampler, outputDir, outputTemplate } =
        await generationContext(command, options);
      if (options.prompts && options.prompt)
        throw new ValidationError("Select --prompt or --prompts.");
      const prompts = options.prompts
        ? await loadPromptFile(options.prompts)
        : options.prompt
          ? [options.prompt]
          : [];
      if (!prompts.length)
        throw new ValidationError("Supply --prompt or a non-empty --prompts file.");
      const concurrency = options.concurrency ?? 1;
      if (concurrency < 1) throw new ValidationError("--concurrency must be at least 1.");

      // Validate every combination before making the first potentially billable request.
      const jobs = await Promise.all(
        buildBatchMatrix(
          prompts,
          options.models ?? [model],
          options.samplers ?? [sampler ?? ""],
        ).map(async (job) => {
          const params = await prepare(job.prompt, job.model, {
            sampler: job.sampler || undefined,
            index: job.index,
          });
          return {
            job: { ...job, model: params.model, sampler: params.sampler },
            params,
            payload: buildGeneratePayload(params),
          };
        }),
      );
      if (!jobs.length) throw new ValidationError("No jobs. Check --models and --samplers.");
      if (options.dryRun) {
        for (const { payload } of jobs) preview(payload);
        return;
      }
      const batch = jobs.length > 1;
      if (batch) {
        await confirmJobs(
          jobs.map(({ params: p }) =>
            [
              `${p.model} ${p.sampler} ${p.width}x${p.height} ${p.steps} steps ${JSON.stringify(p.prompt)}`,
              referenceCost(p.references),
            ]
              .filter(Boolean)
              .join(" — "),
          ),
        );
      }
      await prepareOutputDir(outputDir);
      let stopped = false;
      const tasks = jobs.map(({ job, params, payload }) => async (): Promise<BatchResult> => {
        if (stopped) {
          return { job, success: false, error: "Not sent after earlier failure.", durationMs: 0 };
        }
        const start = Date.now();
        const record = {
          prompt: params.prompt,
          model: params.model,
          sampler: params.sampler,
          seed: params.seed,
        };
        const log = batch || context.config.manifestEnabled;
        let filename = "";
        try {
          filename = await executeGeneration(context, params, payload, outputTemplate, job.index);
          if (log)
            await appendManifest(outputDir, {
              ...record,
              filename,
              success: true,
              timestamp: context.now().toISOString(),
            });
          return { job, success: true, filePath: filename, durationMs: Date.now() - start };
        } catch (error) {
          // Allow in-flight requests to finish but avoid further charges after failure.
          stopped = true;
          const message = error instanceof Error ? error.message : String(error);
          if (!filename && log)
            await appendManifest(outputDir, {
              ...record,
              filename,
              success: false,
              error: message,
              timestamp: context.now().toISOString(),
            }).catch((err) => context.logger.error("Failed to record error:", err.message));
          if (!batch) throw error;
          return { job, success: false, error: message, durationMs: Date.now() - start };
        }
      });
      const results = await runWithConcurrency(tasks, concurrency);
      if (batch) printBatchSummary(results);
      if (results.some((r) => !r.success))
        throw new CliError("COMMAND_ERROR", "One or more jobs failed.");
    });
}
