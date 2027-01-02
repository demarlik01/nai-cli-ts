import type { Command } from "commander";
import {
  MODEL_IDS,
  MODEL_PROFILES,
  MODEL_ALIASES,
  inpaintId,
  referenceCapabilities,
} from "../novelai/models.js";

export function registerModelsCommand(program: Command): void {
  program
    .command("models")
    .description("List local model IDs, defaults and capabilities (no token needed)")
    .option("--json", "Print machine-readable profiles")
    .action(({ json }: { json?: boolean }) => {
      const aliases = new Map([...MODEL_ALIASES].map(([alias, id]) => [id, alias]));
      const rows = MODEL_IDS.map((id) => ({
        id,
        alias: aliases.get(id),
        ...MODEL_PROFILES[id],
        ...referenceCapabilities(id),
        inpaint: inpaintId(id),
      }));
      if (json) return void console.log(JSON.stringify(rows, null, 2));
      console.log("Model                         Alias            Steps  CFG  Characters  Alpha");
      for (const row of rows) {
        console.log(
          [
            row.id.padEnd(29),
            (row.alias ?? "-").padEnd(16),
            String(row.steps).padEnd(6),
            String(row.scale).padEnd(4),
            String(row.maxCharacters).padEnd(11),
            row.alpha ? "yes" : "-",
          ].join(" "),
        );
      }
      console.log("V5 Full supports --effort medium (14 steps, Euler Ancestral only).");
      console.log("V5 Curated inpainting uses V4.5 Curated. Availability depends on the API.");
      console.log(
        "Precise Reference: V4.5 and V5 (no Medium or native V5 inpainting). Vibe Transfer: V4 and V4.5.",
      );
    });
}
