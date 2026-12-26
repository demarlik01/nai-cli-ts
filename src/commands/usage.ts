import type { Command } from "commander";
import { z } from "zod";
import { createRuntimeContext, clientFor } from "../core/context.js";
import { ENDPOINTS } from "../novelai/endpoints.js";
import { ValidationError } from "../core/errors.js";

const subscription = z.object({
  usage: z
    .object({
      percent: z.number(),
      purchasedPercent: z.number().optional(),
      isNegative: z.boolean().optional(),
      timeUntilNextPercent: z.number().optional(),
    })
    .nullish(),
  trainingStepsLeft: z
    .object({
      fixedTrainingStepsLeft: z.number(),
      purchasedTrainingSteps: z.number(),
    })
    .nullish(),
});

export function registerUsageCommand(program: Command): void {
  program
    .command("usage")
    .description("Check subscription usage and Anlas without generating images")
    .option("--json", "Print only usage and Anlas as JSON")
    .action(async ({ json }: { json?: boolean }, command: Command) => {
      const { config, debug } = command.optsWithGlobals();
      const context = await createRuntimeContext({ configPath: config, debug });
      const response = await clientFor(context).getJson(ENDPOINTS.subscription.path);
      const result = subscription.safeParse(await response.json());
      if (!result.success) throw new ValidationError("Unexpected subscription response.");
      const { usage, trainingStepsLeft: steps } = result.data;
      const anlas = steps ? steps.fixedTrainingStepsLeft + steps.purchasedTrainingSteps : null;
      if (json) return void console.log(JSON.stringify({ usage: usage ?? null, anlas }, null, 2));
      console.log(`Anlas: ${anlas ?? "unavailable"}`);
      if (!usage) return void console.log("Usage: unavailable");
      console.log(`Usage available: ${usage.percent}%${usage.isNegative ? " (exhausted)" : ""}`);
      if (usage.timeUntilNextPercent) console.log(`Next 1% in ${usage.timeUntilNextPercent}s`);
    });
}
