# nai-cli

📖 [한국어 문서](./README-ko.md) | 📐 [Architecture](./docs/ARCHITECTURE.md) | 🎨 [Prompting Guide](./docs/PROMPTING-GUIDE.md)

NovelAI image generation CLI. Supports text-to-image, img2img, inpainting, upscaling, and tag suggestion.

## Installation

```bash
npm install -g nai-cli
```

Or build from source:

```bash
git clone https://github.com/demarlik01/nai-cli-ts.git
cd nai-cli-ts
npm install
npm run build
```

For v0.4.0, use Node.js 18.17+ on 18.x, 20.3+ on 20.x, or 21+. Keep npm optional dependencies enabled for `sharp`.

## V5 quick start

Check for version 0.3.0 or later with `nai --version`. For a source build, use `node dist/cli.js` or run `npm link` after building to use `nai`. V4.5 Curated remains the default.

```bash
nai models
nai generate --model v5-full --effort medium --prompt "a watercolor apple" --dry-run
nai generate --model v5-curated --prompt "two cats, sticker" --characters cats.json --transparent
nai usage --json
```

`nai models --json` and `--dry-run` work offline without a token. Generation may consume Anlas or [Opus V5 allowance](https://journal.novelai.net/opus-usage-limit-explained/). The usage command returns `null` for usage data missing from the subscription response.

`generate`, `img2img` and `inpaint` share these options.

- The V5 defaults are 23 steps and CFG 7. [V5 Full Medium](https://docs.novelai.net/en/image/effort/) requires 14 steps and Euler Ancestral. With `--effort medium`, omit custom negatives and `--cfg-rescale`.
- Use `--format png|webp`, `--transparent` (V5), `--cfg-rescale 0.2`, `--text "文字"`, `--characters <file>`, `--preset <name>` and `--dry-run`. Presets can store the model, effort, format, transparency and numeric options.
- Supply a JSON array as shown below for `--characters`. Use coordinates from 0 to 1 for all characters or omit them all. For automatic placement, try `"two cats | white cat | black cat"`. V5 supports up to 22 characters and V4 supports up to six.
- Match the mask dimensions to the source. V5 Curated inpainting warns and uses V4.5 Curated. Select `--model v5-full` for native V5 inpainting.

`cats.json`

```json
[
  { "prompt": "small fluffy white cat", "x": 0.25, "y": 0.5 },
  { "prompt": "small black cat", "x": 0.75, "y": 0.5 }
]
```

## Image tools in v0.4.0

Use `--dry-run` to validate files offline. Remove it to send a request that may cost Anlas. `generate`, `img2img` and `inpaint` accept the options below. They apply to the current run only.

### Precise Reference

```bash
nai generate --model v5-full --prompt "a pear" --reference apple.png --reference-type style --reference-strength 1.5 --stream --dry-run
nai generate --model v5-curated --prompt "a traveler" --references refs.json --dry-run
```

Use `--reference` for one image. The default type is `character` and strength is 1. For several images, use a list like `refs.json`. Relative paths in a list start at the list's directory.

```json
[
  { "image": "traveler.png", "type": "character", "sameOutfit": false },
  { "image": "coat.png", "type": "outfit", "strength": 1.2 }
]
```

| CLI support | Types and settings |
|---|---|
| V4.5, up to 4 references | `character`, `style`, `character&style`, strength 0–1. Set `--fidelity` or JSON `fidelity` from 0 to 1, default 1. Images are padded with black. |
| V5 Curated and Full High, up to 8 | Adds `outfit` and strength up to 5. JSON `sameOutfit` defaults to false for `character` and true for `character&style`. Images are center-cropped to a supported aspect ratio. |

[Precise Reference](https://docs.novelai.net/en/image/precisereference/) lists 5 extra Anlas per reference per output. V5 Medium and native V5 inpainting are unsupported. Curated inpainting uses V4.5 rules. Choose either Precise Reference or Vibe Transfer.

### Vibe Transfer

```bash
nai vibe encode --image palette.png --information-extracted 0.8 --out ./vibes --dry-run
nai generate --prompt "a pear" --vibe ./vibes/example.vibe.json --vibe-strength 0.6 --dry-run
```

Run the first command without `--dry-run` to encode. Use the printed file path in place of `./vibes/example.vibe.json`. Keep the same V4 or V4.5 model for both commands. The CLI reuses a matching encoding in the same directory based on the input bytes, model and extraction value (0–1, default 1). Generation uses the saved encoding directly. The CLI's `.vibe.json` format is separate from the website's `.naiv4vibe`.

For up to 16 vibes, pass `--vibes list.json` with entries like `[{"file":"palette.vibe.json","strength":0.6}]`. Strength ranges from 0 to 1 and defaults to 0.6. [Vibe Transfer pricing](https://docs.novelai.net/en/image/vibetransfer/) lists 2 Anlas per new encoding and 2 per vibe beyond four per generated image.

### Director Tools and streaming

```bash
nai augment bg-removal --image apple.png --out ./cutouts --dry-run
nai augment colorize --image sketch.png --prompt "red, green" --defry 2 --dry-run
nai augment emotion --image face.png --emotion happy --dry-run
```

[Director Tools](https://docs.novelai.net/en/image/directortools/) also include `lineart`, `sketch`, `declutter` and `declutter-keep-bubbles`. Only `colorize` and `emotion` accept `--prompt` and `--defry` (integer 0–5). Background removal uses `/ai/augment-image` and may incur a separate charge. All returned images are saved.

With `--stream`, generation progress goes to stderr and the final image and JSON paths go to stdout. A failed stream is never replayed. Check `nai usage` before retrying. The CLI's previews and generation sidecars omit image and encoding bytes. **NovelAI can embed the prompt and vibe encoding in the image itself.** Review metadata before sharing.

## Configuration

The environment variable alone is sufficient. Use the `set-token` example only to persist it. Validation is read-only.

A NovelAI API token is required. Subscribe at [NovelAI](https://novelai.net) and obtain your token.

```bash
# Set token
printf '%s' "$NAI_API_TOKEN" | nai config set-token --stdin

# Show config (token is redacted)
nai config show

# Validate config
nai config validate
```

The token can also be set via the `NAI_API_TOKEN` environment variable (overrides the config file).

### Config File

Location: `~/.config/nai-cli/config.json` (respects `XDG_CONFIG_HOME`)

```json
{
  "version": 1,
  "apiToken": "pst-...",
  "defaultModel": "nai-diffusion-4-5-curated",
  "defaultSampler": "k_euler_ancestral",
  "defaultOutputDir": "./outputs",
  "requestTimeoutMs": 60000,
  "maxRetries": 3,
  "debug": false
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `version` | `1` | `1` | Config schema version |
| `apiToken` | string \| null | `null` | NovelAI bearer token |
| `defaultModel` | string | `nai-diffusion-4-5-curated` | Default model ID |
| `defaultSampler` | string | `k_euler_ancestral` | Default sampler ID |
| `defaultOutputDir` | string | `./outputs` | Default output directory |
| `defaultOutputTemplate` | string | — | Default output filename template |
| `requestTimeoutMs` | number | `60000` | Request timeout in ms |
| `maxRetries` | number | `3` | GET retries only (0–10). Generation POST requests are never replayed |
| `manifestEnabled` | boolean | — | Enable manifest logging for non-batch runs |
| `debug` | boolean | `false` | Enable debug logging |

## Global Options

```
--debug          Enable debug logging
--config <path>  Path to config.json
```

## Commands

### `generate` — Text-to-Image

Generate image(s) from a text prompt.

```bash
nai generate --prompt "1girl, blue hair, school uniform, smile"

nai generate \
  --prompt "1girl, blue hair, school uniform" \
  --negative "bad quality, low res" \
  --model nai-diffusion-4-5-curated \
  --width 832 --height 1216 \
  --steps 28 --scale 5.0 \
  --seed 12345 \
  --out ./my-images/
```

| Option | Required | Default | Description |
|--------|----------|---------|-------------|
| `--prompt <text>` | ✅ | — | Prompt text |
| `--negative <text>` | | — | Negative prompt |
| `--model <id>` | | Config default | Model ID |
| `--sampler <id>` | | Config default | Sampler ID |
| `--width <number>` | | `1024` | Image width (multiple of 64) |
| `--height <number>` | | `1024` | Image height (multiple of 64) |
| `--steps <number>` | | `28` (V5 23/14) | Sampling steps (1–50) |
| `--scale <number>` | | `5` (V5 7) | CFG scale |
| `--seed <number>` | | Random | Seed (0–4294967295) |
| `--out <dir>` | | Config default | Output directory |
| `--preset <name>` | | — | Load options from a saved preset |
| `--prompts <file>` | | — | Prompt file (one per line) for batch |
| `--models <ids>` | | — | Comma-separated model IDs for matrix batch |
| `--samplers <ids>` | | — | Comma-separated sampler IDs for matrix batch |
| `--concurrency <n>` | | `1` | Number of concurrent requests |
| `--output-template <tpl>` | | Config default | Output filename template |
| `--dry-run` | | — | Validate and preview without API calls |

Either `--prompt` or `--prompts` is required.

#### Batch Generation

For two or more jobs, approve each request interactively before dispatch. Declining one cancels the entire run. Follow the [API usage guidelines](https://image.novelai.net/docs/) and use `--dry-run` for unattended previews.

Generate multiple images from a prompt file with matrix combinations:

```bash
# Generate all combinations of 2 models × 2 samplers × prompts from file
nai generate \
  --prompts prompts.txt \
  --models nai-diffusion-4-5-curated,nai-diffusion-3 \
  --samplers k_euler,k_dpmpp_2m \
  --concurrency 2

# Dry run to preview jobs
nai generate --prompts prompts.txt --models v5-curated,v5-full --dry-run
```

#### Output Templates

Customize output filenames with template variables:

```bash
nai generate --prompt "1girl" --output-template "{date}_{model}_{seed}_{index}.png"
```

Available variables: `{date}`, `{model}`, `{seed}`, `{index}`, `{prompt}`, `{sampler}`.

### `preset` — Preset Management

Save and reuse generation options.

```bash
# Save a preset
nai preset save my-style --model nai-diffusion-4-5-curated --width 832 --height 1216 --steps 28

# List presets
nai preset list

# Show preset contents
nai preset show my-style

# Use a preset (CLI flags override preset values)
nai generate --preset my-style --prompt "1girl, blue hair"

nai preset delete my-style
```

Presets are stored in `~/.config/nai-cli/presets/*.json`.

### `img2img` — Image-to-Image

Generate image(s) from an input image and prompt.

```bash
nai img2img \
  --image input.png \
  --prompt "1girl, blue hair, school uniform" \
  --strength 0.7 \
  --noise 0.1 \
  --out ./outputs/
```

| Option | Required | Default | Description |
|--------|----------|---------|-------------|
| `--image <path>` | ✅ | — | Input image path |
| `--prompt <text>` | ✅ | — | Prompt text |
| `--strength <number>` | ✅ | — | Transformation strength (0–1) |
| `--noise <number>` | ✅ | — | Noise amount (0–1) |
| `--negative <text>` | | — | Negative prompt |
| `--model <id>` | | Config default | Model ID |
| `--sampler <id>` | | Config default | Sampler ID |
| `--width <number>` | | Input size | Image width |
| `--height <number>` | | Input size | Image height |
| `--steps <number>` | | `28` (V5 23/14) | Sampling steps |
| `--scale <number>` | | `5` (V5 7) | CFG scale |
| `--seed <number>` | | Random | Seed |
| `--out <dir>` | | Config default | Output directory |

### `inpaint` — Inpainting

Redraw the white area of the mask. Source, mask and output must have identical dimensions.

```bash
nai inpaint \
  --image input.png \
  --mask mask.png \
  --prompt "red eyes" \
  --strength 0.7 \
  --out ./outputs/
```

| Option | Required | Default | Description |
|--------|----------|---------|-------------|
| `--image <path>` | ✅ | — | Input image path |
| `--mask <path>` | ✅ | — | Mask image path |
| `--prompt <text>` | ✅ | — | Prompt text |
| `--strength <number>` | ✅ | — | Inpainting strength (0–1) |
| `--negative <text>` | | — | Negative prompt |
| `--model <id>` | | Config default | Model ID |
| `--sampler <id>` | | Config default | Sampler ID |
| `--width <number>` | | Input size | Image width |
| `--height <number>` | | Input size | Image height |
| `--steps <number>` | | `28` (V5 23/14) | Sampling steps |
| `--scale <number>` | | `5` (V5 7) | CFG scale |
| `--seed <number>` | | Random | Seed |
| `--out <dir>` | | Config default | Output directory |

### `upscale` — Image Upscaling

Upscale an image.

```bash
nai upscale --image input.png --blur 0 --out ./outputs/
```

| Option | Required | Default | Description |
|--------|----------|---------|-------------|
| `--image <path>` | ✅ | — | Input image path |
| `--model <id>` | | `v5-curated` | The upscaler selects the factor. Remove the old `--scale` flag. |
| `--blur <number>` | | `0` | 0, 0.30, 0.35, 0.40, 0.45, 0.50 |
| `--out <dir>` | | Config default | Output directory |

### `suggest-tags` — Tag Suggestion

Suggest prompt tags based on input text.

```bash
# JSON output (default)
nai suggest-tags --prompt "1girl, blue hair"

# Table output with Japanese tags
nai suggest-tags --prompt "1girl" --format table --lang jp
```

| Option | Required | Default | Description |
|--------|----------|---------|-------------|
| `--prompt <text>` | ✅ | — | Prompt text |
| `--model <id>` | | Config default | Model ID |
| `--lang <code>` | | — | Tag language (`en` or `jp`) |
| `--format <type>` | | `json` | Output format (`json` or `table`) |

### `config` — Configuration Management

```bash
printf '%s' "$NAI_API_TOKEN" | nai config set-token --stdin   # Save API token
nai config show                # Show config (token redacted)
nai config validate            # Validate config file
```

## Supported Models

| Model | ID |
|-------|-----|
| V5 Full | `nai-diffusion-5-full` (`v5-full`) |
| V5 Full Medium | `nai-diffusion-5-full-medium` (`v5-full-medium`) |
| V5 Curated | `nai-diffusion-5-curated` (`v5-curated`) |
| V4.5 Curated | `nai-diffusion-4-5-curated` |
| V4.5 Full | `nai-diffusion-4-5-full` |
| V4 Full | `nai-diffusion-4-full` |
| V4 Curated | `nai-diffusion-4-curated` |
| V3 | `nai-diffusion-3` |
| V3 Inpainting | `nai-diffusion-3-inpainting` |
| Furry V3 | `nai-diffusion-furry-3` |
| V2 | `nai-diffusion-2` |
| V1 | `nai-diffusion` |
| Safe Diffusion | `safe-diffusion` |

V4/V4.5/V5 models automatically use the V4 prompt structure (`v4_prompt`).

## Samplers

`k_euler`, `k_euler_ancestral`, `k_dpmpp_2s_ancestral`, `k_dpmpp_2m`, `k_dpmpp_sde`, `ddim`

## Output

- Image: `<model>-seed-<seed>-img-<n>.png` / `.webp` (or custom template)
- Metadata: `<model>-seed-<seed>-img-<n>.json`

Default output directory is `./outputs/` (configurable).

Saved JSON contains prompts and settings. Input images and masks are omitted. Filename collisions get a numeric suffix.

### Manifest Logging

Batch runs automatically create `manifest.jsonl` in the output directory. Each line records:

```json
{"prompt":"...","model":"...","sampler":"...","seed":123,"filename":"out.png","success":true,"timestamp":"2026-02-18T00:00:00.000Z"}
```

For non-batch single generations, enable manifest logging via config:

```json
{ "manifestEnabled": true }
```

## License

MIT
