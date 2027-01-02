export interface GlobalCliOptions {
  debug?: boolean;
  config?: string;
}

export interface GenerateCommandOptions {
  prompt?: string;
  negative?: string;
  model?: string;
  sampler?: string;
  width?: number;
  height?: number;
  steps?: number;
  scale?: number;
  cfgRescale?: number;
  effort?: "medium" | "high";
  transparent?: boolean;
  format?: "png" | "webp";
  characters?: string;
  text?: string;
  seed?: number;
  out?: string;
  preset?: string;
  prompts?: string;
  models?: string[];
  samplers?: string[];
  concurrency?: number;
  outputTemplate?: string;
  dryRun?: boolean;
  stream?: boolean;
  reference?: string;
  references?: string;
  referenceType?: string;
  referenceStrength?: number;
  fidelity?: number;
  vibe?: string;
  vibes?: string;
  vibeStrength?: number;
}

export interface EditCommandOptions extends GenerateCommandOptions {
  prompt: string;
  image: string;
  mask?: string;
  strength: number;
  noise?: number;
}

export interface SuggestTagsCommandOptions {
  prompt: string;
  model?: string;
  lang?: "en" | "jp";
  format?: "json" | "table";
}
