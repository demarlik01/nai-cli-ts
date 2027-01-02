# NovelAI Image API Analysis

## Current CLI contract · 2026-12-26

Use the [image service OpenAPI 3.1 document](https://image.novelai.net/docs/openapi.json).
The [old host](https://api.novelai.net/docs/) directs clients to the generation services.
The [scripting API](https://docs.novelai.net/en/scripting/api-reference/) covers scripts running inside the editor.

| Method and route on `https://image.novelai.net` | CLI behavior |
|---|---|
| POST `/ai/generate-image` | `generate`, `img2img`, `infill` actions. Request JSON and prefer ZIP responses. Accept PNG and WebP, including base64 images in JSON. |
| POST `/ai/generate-image-stream` | Set `parameters.stream` to `sse`. Parse intermediate progress, errors and one base64 final image. V4.5 PNG and V5 Full WebP passed live tests. |
| POST `/ai/encode-vibe` | Send `model`, `image`, `information_extracted`. Store the binary encoding in a private CLI JSON file. V4.5 Curated encoding and reuse passed live tests. |
| POST `/ai/augment-image` | Send `req_type`, base64 input, dimensions and tool-specific fields. Live tests returned one PNG for `lineart` and three for `bg-removal`. |
| POST `/ai/upscale` | Send `image`, `model` and `declared_blur_sigma`. A test with `nai-diffusion-5-curated` returned 1024×1024 for a 512×512 input. Read actual dimensions from the output. |
| GET `/ai/generate-image/suggest-tags` | Send `model`, `prompt` and optionally `lang`. Default output is JSON. |
| GET `/user/subscription` | Expose only the optional `usage` fields and total Anlas from `trainingStepsLeft`. |

The [official V5 release](https://journal.novelai.net/image-generation-novelai-diffusion-v5-is-here-c2df7c6b8d2d/) describes Full and Curated. The OpenAPI model field is a string. The following combinations worked in individual CLI tests on 2026-12-26.

| Request | Model |
|---|---|
| Full Medium generation | `nai-diffusion-5-full-medium` |
| Curated generation with coordinates and transparent background | `nai-diffusion-5-curated` |
| Full img2img with WebP output | `nai-diffusion-5-full` |
| Full and Medium inpainting | `nai-diffusion-5-full-inpainting`, `nai-diffusion-5-full-medium-inpainting` |
| Curated inpainting through the V4.5 fallback | `nai-diffusion-4-5-curated-inpainting` |

V5 uses `params_version: 4`, `v4_prompt`, `v4_negative_prompt` and Karras scheduling.
[Medium](https://docs.novelai.net/en/image/effort/) uses 14 Euler Ancestral steps and disallows custom negatives and guidance rescaling.
Follow the [service guidelines](https://image.novelai.net/docs/) for individual approval. Preflight a matrix before sending it. Only GET requests retry. A POST with an interrupted download may have been billed.

---

### Reference settings in 0.4.0

- [Precise Reference](https://docs.novelai.net/en/image/precisereference/) uses five aligned `director_reference_*` arrays. V4.5 uses black padding and secondary strength of 1 minus fidelity. V5 uses center crops and secondary strength zero. A V5 Full stream returned the requested style strength of 1.5 in the WebP metadata.
- The [community model notes](https://github.com/LlmKira/novelai-python/releases) document V5's `costume`, `character_mainoutfit` and `character&style_anyoutfit` caption variants. These mappings are covered by local tests. The CLI limits lists to four references on V4.5 and eight on V5.
- [Vibe Transfer](https://docs.novelai.net/en/image/vibetransfer/) uses the three `reference_*_multiple` arrays. A generated PNG included the encoding in its embedded metadata. The CLI preserves the downloaded image bytes but omits these encodings from previews and JSON sidecars.
- A stream has an idle timeout of `requestTimeoutMs` and a total deadline of five times that value. The client never replays a POST after a failure.

## Historical notes · February 2026

The remaining sections preserve the original research. Host routing, retries, supported models and upload formats below are historical. Use the current contract above when implementing changes.

Date: 2026-02-17 (updated 2026-02-18)
Scope: NovelAI image-generation API surface needed for `nai-cli`

## API Host Architecture

NovelAI는 API를 분리하는 과정에 있다:

- **`api.novelai.net`** — Primary/Legacy API. 로그인, 구독, 스토리 저장 + 레거시 생성 엔드포인트
- **`image.novelai.net`** — 신규 Image Generation API. 이미지 생성 전용으로 분리
- **`text.novelai.net`** — 신규 Text Generation API. 텍스트 생성 전용으로 분리

일부 이미지 엔드포인트는 아직 `api.novelai.net`에만 존재하고 `image.novelai.net`으로 이전되지 않았다.
`nai-cli`는 두 호스트를 모두 지원해야 한다.

## Sources and Confidence

This analysis combines:

- **Official Swagger specs** — `image.novelai.net/docs/doc.json` (OpenAPI 2.0, 61KB) 및 `api.novelai.net/docs/` Swagger UI 직접 확인
- Official user docs (`docs.novelai.net`) for features and parameter behavior.
- Active community SDK/source code for payload and response handling.

Confidence labels used below:

- `Official`: Confirmed in NovelAI first-party docs.
- `Mirror`: From Swagger-like mirror docs of the image API.
- `Community`: Derived from active SDK implementations and unofficial docs.
- `Inferred`: Cross-source inference, not explicitly guaranteed by NovelAI.

## 1. Authentication

## 1.1 Method

- Image API calls use `Authorization: Bearer <token>`. (`Mirror`, `Community`)
- Base image host is `https://image.novelai.net`. (`Mirror`, `Community`)

## 1.2 Token Acquisition

- Community clients authenticate against account endpoints (for example, `POST /user/login` on NovelAI account API) and then reuse the returned token for image calls. (`Community`)
- For `nai-cli`, safest approach is to accept a user-provided API token first, then optionally add login-helper flow later. (`Inferred`)

## 1.3 Recommended CLI Contract

- Store token in `~/.config/nai-cli/config.json`.
- Never print token in normal logs.
- Redact token in debug/error output.

## 2. Image-Related Endpoints

The following endpoints were found across mirror docs and active SDKs.

### image.novelai.net (신규 Image API)

| Method | Path | Purpose | Confidence |
|---|---|---|---|
| POST | `/ai/generate-image` | Text-to-image, img2img, inpaint/infill, and related generation actions | `Official Swagger` |
| POST | `/ai/generate-image-stream` | Streaming image generation (msgpack) | `Official Swagger` |
| GET | `/ai/generate-image/suggest-tags` | Tag suggestion from text seed | `Official Swagger` |
| POST | `/ai/augment-image` | Image augmentation (Director Tools: emotion/line-art/debackground) | `Official Swagger` |
| POST | `/ai/encode-vibe` | Encode vibes for vibe transfer | `Official Swagger` |

### api.novelai.net (Primary/Legacy — 아직 image.novelai.net으로 미이전)

| Method | Path | Purpose | Confidence |
|---|---|---|---|
| POST | `/ai/generate-image` | Image generation (레거시, 위와 동일) | `Official Swagger` |
| POST | `/ai/upscale` | Upscale an existing image | `Official Swagger` |
| POST | `/ai/classify` | Image classification | `Official Swagger` |
| POST | `/ai/annotate-image` | Image annotation/caption/tags | `Official Swagger` |
| GET | `/ai/generate-image/suggest-tags` | Tag suggestion (레거시) | `Official Swagger` |
| POST | `/ai/generate-prompt` | Prompt generation helper | `Official Swagger` |

**Note:** `upscale`, `classify`, `annotate-image`는 현재 `api.novelai.net`에만 존재. nai-cli는 이 엔드포인트들에 대해 `api.novelai.net`을 호스트로 사용해야 한다.

### 2.1 `POST /ai/generate-image`

Primary endpoint for generation.

Request patterns seen:

- `multipart/form-data` with:
  - `input`: JSON string containing `{ model, action, parameters }`
  - optional binary file parts for source/mask depending on action (`Community`)
- JSON body variant where source image/mask are base64 fields inside `parameters` (`Community`)

Core request envelope:

```json
{
  "model": "nai-diffusion-4-5-curated",
  "action": "generate",
  "parameters": {
    "width": 1024,
    "height": 1024,
    "steps": 28,
    "scale": 5,
    "sampler": "k_euler_ancestral",
    "seed": 123456789,
    "n_samples": 1,
    "prompt": "1girl, cinematic lighting",
    "negative_prompt": "lowres, blurry"
  }
}
```

Observed `action` values (`Community`):

- `generate`
- `img2img`
- `infill`
- `colorize`
- `emotion`
- `lineart`

Response:

- Typically `application/zip` containing one or more PNG files and metadata text/json sidecar entries. (`Community`, `Mirror`, old unofficial docs)

### 2.2 `POST /ai/generate-image/suggest-tags`

Purpose:

- Suggest prompt tags for a chosen model.

Common request:

```json
{
  "model": "nai-diffusion-4-5-curated",
  "prompt": "1girl in a red jacket"
}
```

Common response shape (`Community`):

```json
{
  "model": "nai-diffusion-4-5-curated",
  "tags": [
    { "tag": "red jacket", "confidence": 0.94 }
  ]
}
```

### 2.3 `POST /ai/upscale`

Purpose:

- Upscale input image by `scale` (and in some docs width/height constraints).

Request pattern:

- multipart with image file and scalar params (commonly `scale`). (`Mirror`, `Community`)

Response:

- Usually single image bytes (`image/png` / octet-stream depending on server). (`Community`)

### 2.4 `POST /ai/augment-image`

Purpose:

- Auxiliary image transforms; observed fields include:
  - `req_type`
  - `image`
  - `width`, `height`
  - `defry`
  - `prompt`
  - `emotion`
  - `seed`

This endpoint is not well documented in official user docs; behavior appears mode-dependent. (`Community`)

### 2.5 `POST /ai/annotate-image`

Purpose:

- Image annotation/tagging/caption helper from uploaded image. (`Community`)

### 2.6 `POST /ai/classify-image` vs `POST /ai/classify`

Observed inconsistency:

- Some docs/clients use `/ai/classify-image`.
- Some active wrappers call `/ai/classify`.

Treat as compatibility risk and implement fallback routing. (`Mirror` + `Community`)

### 2.7 `POST /ai/generate-prompt`

Purpose:

- Prompt-assist helper endpoint seen in SDKs. (`Community`)

## 3. Parameter Surface

## 3.1 Models

Official UI-facing model families (`Official`):

- Anime v4.5 Curated
- Anime v4.5 Full
- Anime v4
- Anime v3
- Furry v3
- Anime v2
- Anime v1
- Furry
- Inpainting models

Community-observed API model IDs (`Community`):

- `safe-diffusion`
- `nai-diffusion`
- `nai-diffusion-2`
- `nai-diffusion-3`
- `nai-diffusion-furry`
- `nai-diffusion-furry-3`
- `nai-diffusion-3-inpainting`
- `nai-diffusion-4-full`
- `nai-diffusion-4-curated`
- `nai-diffusion-4-5-full`
- `nai-diffusion-4-5-curated`

## 3.2 Samplers

Officially listed options include (`Official`):

- `k_euler` (Euler)
- `k_euler_ancestral` (Euler Ancestral; commonly recommended default)
- `k_dpmpp_2s_ancestral` (DPM++ 2S Ancestral)
- `k_dpmpp_2m` (DPM++ 2M)
- `k_dpmpp_sde` (DPM++ SDE)
- `ddim`

Community clients expose additional variants (`Community`):

- `k_dpmpp_2m_sde`
- `k_dpmpp_2m_sde_gpu`
- `k_dpmpp_3m_sde`
- `k_dpmpp_3m_sde_gpu`
- `k_lms`
- `nai_smea`
- `nai_smea_dyn`

## 3.3 Size and Resolution Rules

From official image settings docs (`Official`):

- Width and height should be multiples of 64.
- For V4.5 models: max width/height documented as `4096x4096`.
- For older models: max total pixel count documented as `28,311,552`.

Community preset size buckets (`Community`):

- 512x768
- 832x1216
- 1024x1024
- 1216x832
- 1472x704

## 3.4 Common Generation Parameters

Common fields across official docs and SDKs:

- `prompt` / negative prompt (`uc` alias appears in some clients)
- `seed`
- `steps`
- `scale` (CFG)
- `n_samples`
- `sampler`
- `width`, `height`
- `strength` (img2img/inpaint)
- `noise` and advanced toggles (mode-specific)

Advanced/community fields frequently seen:

- `qualityToggle`
- `sm` / `sm_dyn` (SMEA toggles)
- `cfg_rescale`
- `noise_schedule` (`native`, `karras`, `exponential`, `polyexponential`)
- `dynamic_thresholding`
- `controlnet_model`, `controlnet_condition`, `controlnet_strength`
- `add_original_image`
- `extra_noise_seed`
- `skip_cfg_above_sigma`

V4 prompt object fields seen in community SDKs:

- `v4_prompt`
- `v4_negative_prompt`
- nested controls such as `use_coords` and `use_order`

## 4. Request/Response Formats

## 4.1 Content Types

- Generation usually accepts multipart payloads with JSON `input` field and optional image/mask binaries.
- Some wrappers successfully use JSON + base64 image fields for certain actions.
- Responses vary by endpoint:
  - ZIP archives for generation/augmentation
  - JSON for metadata endpoints
  - Raw image bytes for upscale

## 4.2 Error Shapes

Not consistently documented. Community wrappers generally expect:

- JSON error payloads with message/details
- HTTP status based failures (`401`, `403`, `422`, `429`, `5xx`)

Recommendation: normalize unknown server errors into a single CLI error format that includes HTTP status + parsed body snippet.

## 5. Rate Limits and Quotas

- No explicit per-minute/per-second rate-limit policy was found in official user docs or public Swagger mirror. (`Official` + `Mirror`)
- Practical control mechanism appears to be account quota/credit usage (Anlas) and server-side throttling. (`Official` + `Community`)
- Implement client-side safeguards:
  - bounded concurrency
  - retry with exponential backoff on `429`/`503`
  - idempotent output naming for retry safety

## 6. Known Quirks and Undocumented Behavior

1. Endpoint name drift (`/ai/classify` vs `/ai/classify-image`).
2. Mixed request style support (multipart file parts vs base64 in JSON) depending on client/action.
3. `generate-image` response is frequently ZIP even for one image; CLI must always sniff/decompress.
4. Some advanced params are silently ignored depending on model/action (for example, certain ControlNet or scheduler flags on unsupported models).
5. Legacy fields (`uc`, `legacy_*`) still appear in community clients; do not assume all are valid on latest models.
6. Inpainting/img2img behavior depends on mask/source handling; missing mask may trigger fallback or server-side interpretation differences.

## 7. Implementation Guidance for `nai-cli`

1. Build transport that supports both JSON and multipart requests for `generate-image`.
2. Add automatic response handler:
   - if ZIP -> extract PNG(s) + metadata
   - if PNG/octet-stream -> write directly
   - if JSON -> parse and print structured output
3. Keep model/sampler registries data-driven and updateable.
4. Add endpoint fallback for classify path differences.
5. Treat docs as partially unstable and preserve `--raw` debug mode for quick API drift diagnosis.

## References

Official:

- https://docs.novelai.net/en/image
- https://docs.novelai.net/en/image-generation-settings
- https://docs.novelai.net/en/image-generation-advanced-settings
- https://docs.novelai.net/en/image-to-image
- https://docs.novelai.net/en/inpainting
- https://image.novelai.net/docs/index.html#/

Swagger-adjacent mirror:

- https://docs.newapi.ai/en/api/novelai-image/

Community SDKs and docs:

- https://novelai-api.readthedocs.io/en/latest/novelai_api/ai/
- https://novelai-api.readthedocs.io/en/latest/novelai_api/user/
- https://docs.rs/novelapi/latest/src/novelapi/image.rs.html
- https://docs.rs/novelapi/latest/src/novelapi/request.rs.html
- https://docs.rs/novelapi/latest/src/novelapi/options.rs.html
- https://docs.rs/novelapi/latest/src/novelapi/imagepreset.rs.html
- https://api.stash.wiki/novelai-api/endpoints/image/
