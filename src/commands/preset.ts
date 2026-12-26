import { Command } from "commander";

import { ValidationError } from "../core/errors.js";
import { deletePreset, listPresets, loadPreset, savePreset } from "../preset/store.js";
import { presetSchema } from "../preset/schema.js";
import { addModelOptions } from "./generation.js";

export function registerPresetCommand(program: Command): void {
  const preset = program.command("preset").description("Manage generation presets");

  addModelOptions(preset.command("save"))
    .argument("<name>", "Preset name")
    .description("Save generation options as a preset")
    .action(async (name: string, options) => {
      const result = presetSchema.safeParse({ ...options, name, outputDir: options.out });
      if (!result.success) throw new ValidationError(result.error.message);
      const filePath = await savePreset(result.data);
      console.log(`Preset '${name}' saved to ${filePath}`);
    });

  preset
    .command("list")
    .description("List available presets")
    .action(async () => {
      const names = await listPresets();
      if (names.length === 0) {
        console.log("No presets found.");
        return;
      }
      for (const name of names) {
        console.log(name);
      }
    });

  preset
    .command("show")
    .argument("<name>", "Preset name")
    .description("Show preset contents")
    .action(async (name: string) => {
      const presetData = await loadPreset(name);
      console.log(JSON.stringify(presetData, null, 2));
    });

  preset
    .command("delete")
    .argument("<name>", "Preset name")
    .description("Delete a preset")
    .action(async (name: string) => {
      await deletePreset(name);
      console.log(`Preset '${name}' deleted.`);
    });
}
