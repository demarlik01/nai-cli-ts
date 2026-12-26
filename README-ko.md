# nai-cli

📖 [English](./README.md) | 📐 [아키텍처](./docs/ARCHITECTURE-ko.md) | 🎨 [프롬프트 가이드](./docs/PROMPTING-GUIDE-ko.md)

NovelAI 이미지 생성 CLI. 텍스트-이미지 생성, img2img, 인페인팅, 업스케일, 태그 추천을 지원한다.

## 설치

```bash
npm install -g nai-cli
```

또는 소스에서 빌드:

```bash
git clone https://github.com/demarlik01/nai-cli-ts.git
cd nai-cli-ts
npm install
npm run build
```

v0.4.0은 Node.js 18.x에서 18.17 이상, 20.x에서 20.3 이상, 또는 21 이상이 필요하다. `sharp`가 동작하려면 npm의 선택적 의존성도 설치해야 한다.

## V5 빠른 시작

`nai --version`으로 0.3.0 이상인지 확인한다. 소스에서 빌드했다면 `node dist/cli.js`로 실행하거나 `npm link`로 `nai` 명령을 연결한다. 기본 모델은 V4.5 Curated로 유지된다.

```bash
nai models
nai generate --model v5-full --effort medium --prompt "a watercolor apple" --dry-run
nai generate --model v5-curated --prompt "two cats, sticker" --characters cats.json --transparent
nai usage --json
```

`nai models --json`과 `--dry-run`은 토큰 없이 쓸 수 있다. 실제 생성은 Anlas 또는 [Opus V5 사용량](https://journal.novelai.net/opus-usage-limit-explained/)을 소모할 수 있다. `usage`는 구독 API가 제공하는 값만 표시하고, 사용률 정보가 없으면 JSON에 `null`을 반환한다.

`generate`, `img2img`, `inpaint`가 다음 옵션을 공유한다.

- V5 기본값은 23스텝, CFG 7이다. [V5 Full Medium](https://docs.novelai.net/en/image/effort/)은 14스텝과 Euler Ancestral만 지원한다. `--effort medium`을 선택하면 사용자 지정 네거티브와 `--cfg-rescale`을 함께 사용할 수 없다.
- `--format png|webp`, `--transparent`(V5), `--cfg-rescale 0.2`, `--text "文字"`, `--characters <file>`, `--preset <name>`, `--dry-run`을 사용할 수 있다. 프리셋에는 모델, Effort, 형식, 투명 배경과 수치 설정을 저장할 수 있다.
- `--characters`에는 아래와 같은 JSON 배열 파일을 전달한다. 좌표는 0~1이며 모두 지정하거나 모두 생략한다. 자동 배치에는 `"two cats | white cat | black cat"`도 쓸 수 있다. V5는 최대 22명, V4 계열은 최대 6명이다.
- 마스크와 원본 크기는 같아야 한다. V5 Curated 인페인팅은 경고 후 V4.5 Curated를 사용한다. V5 기능이 필요하면 `--model v5-full`을 지정한다.

`cats.json`

```json
[
  { "prompt": "small fluffy white cat", "x": 0.25, "y": 0.5 },
  { "prompt": "small black cat", "x": 0.75, "y": 0.5 }
]
```

## v0.4.0 이미지 도구

`--dry-run`으로 파일과 요청을 오프라인에서 확인할 수 있다. 이 옵션을 빼면 요청을 보내며 Anlas가 들 수 있다. `generate`, `img2img`, `inpaint`에서 참조와 스트리밍 옵션을 사용할 수 있다. 프리셋에는 저장되지 않는다.

### 정밀 참조

```bash
nai generate --model v5-full --prompt "a pear" --reference apple.png --reference-type style --reference-strength 1.5 --stream --dry-run
nai generate --model v5-curated --prompt "a traveler" --references refs.json --dry-run
```

이미지가 한 장이면 `--reference`로 지정한다. 기본 유형은 `character`, 강도는 1이다. 여러 장이면 아래와 같은 `refs.json` 파일을 사용한다. 목록 안의 상대 경로는 목록 파일이 있는 폴더를 기준으로 해석한다.

```json
[
  { "image": "traveler.png", "type": "character", "sameOutfit": false },
  { "image": "coat.png", "type": "outfit", "strength": 1.2 }
]
```

| CLI 지원 범위 | 유형과 설정 |
|---|---|
| V4.5, 최대 4장 | `character`, `style`, `character&style` 지원. 강도는 0~1이다. `--fidelity` 또는 JSON의 `fidelity`는 0~1이고 기본값은 1이다. 비는 영역을 검은색으로 채운다. |
| V5 Curated와 Full High, 최대 8장 | `outfit`을 추가로 지원하고 강도는 0~5다. JSON의 `sameOutfit` 기본값은 `character`에서 false, `character&style`에서 true다. 캔버스에 맞게 중앙을 기준으로 자른다. |

[정밀 참조 공식 안내](https://docs.novelai.net/en/image/precisereference/)에 따르면 출력 이미지 한 장마다 참조 한 장당 5 Anlas가 추가된다. V5 Medium과 V5 네이티브 인페인팅은 지원하지 않는다. Curated 인페인팅은 V4.5 규칙을 따른다. 정밀 참조와 Vibe Transfer 중 하나만 선택한다.

### Vibe Transfer

```bash
nai vibe encode --image palette.png --information-extracted 0.8 --out ./vibes --dry-run
nai generate --prompt "a pear" --vibe ./vibes/example.vibe.json --vibe-strength 0.6 --dry-run
```

첫 명령에서 `--dry-run`을 빼고 인코딩한 뒤 출력된 경로를 두 번째 명령의 `./vibes/example.vibe.json` 자리에 넣는다. 두 명령 모두 같은 V4 또는 V4.5 모델을 선택한다. 원본 데이터, 모델, 추출량(0~1, 기본 1)이 같으면 같은 출력 폴더의 기존 파일을 재사용한다. 생성할 때는 추가 인코딩 요청을 보내지 않는다. `.vibe.json`은 CLI 전용 형식이며 웹의 `.naiv4vibe`와 호환되지 않는다.

여러 개를 쓰려면 `[{"file":"palette.vibe.json","strength":0.6}]`처럼 목록을 만들고 `--vibes list.json`으로 최대 16개까지 지정한다. 강도는 0~1이고 기본값은 0.6이다. [공식 요금 안내](https://docs.novelai.net/en/image/vibetransfer/)에 따르면 새 인코딩마다 2 Anlas가 들고, 다섯 번째 Vibe부터 하나당 생성 이미지마다 2 Anlas가 추가된다.

### Director Tools와 스트리밍

```bash
nai augment bg-removal --image apple.png --out ./cutouts --dry-run
nai augment colorize --image sketch.png --prompt "red, green" --defry 2 --dry-run
nai augment emotion --image face.png --emotion happy --dry-run
```

[Director Tools](https://docs.novelai.net/en/image/directortools/)에는 `lineart`, `sketch`, `declutter`, `declutter-keep-bubbles`도 있다. `--prompt`와 `--defry`(0~5 정수)는 `colorize`와 `emotion`에서 쓸 수 있다. 배경 제거는 `/ai/augment-image`로 요청하며 추가 비용이 발생할 수 있다. 반환된 이미지를 모두 저장한다.

`--stream`을 사용하면 진행 단계는 표준 오류로, 최종 이미지와 JSON 경로는 표준 출력으로 보낸다. 스트리밍 실패 시 자동 재시도하지 않는다. 재시도 전 `nai usage`로 사용량을 확인한다. 미리보기와 생성 결과의 별도 JSON 파일에서는 이미지와 인코딩 데이터를 제외한다. **NovelAI가 이미지 자체에 프롬프트와 Vibe 인코딩을 포함할 수 있다.** 공유 전에 메타데이터를 확인한다.

## 설정

환경변수만 써도 된다. 파일에 저장할 때만 아래의 `set-token`을 실행한다. `config validate`는 읽기 전용이다.

NovelAI API 토큰이 필요하다. [NovelAI](https://novelai.net)에서 구독 후 토큰을 발급받는다.

```bash
# 토큰 설정
printf '%s' "$NAI_API_TOKEN" | nai config set-token --stdin

# 설정 확인 (토큰은 마스킹됨)
nai config show

# 설정 검증
nai config validate
```

`NAI_API_TOKEN` 환경변수로도 토큰을 설정할 수 있다 (설정 파일보다 우선).

### 설정 파일

위치: `~/.config/nai-cli/config.json` (`XDG_CONFIG_HOME` 존중)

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

| 필드 | 타입 | 기본값 | 설명 |
|------|------|--------|------|
| `version` | `1` | `1` | 설정 스키마 버전 |
| `apiToken` | string \| null | `null` | NovelAI 베어러 토큰 |
| `defaultModel` | string | `nai-diffusion-4-5-curated` | 기본 모델 ID |
| `defaultSampler` | string | `k_euler_ancestral` | 기본 샘플러 ID |
| `defaultOutputDir` | string | `./outputs` | 기본 출력 디렉토리 |
| `defaultOutputTemplate` | string | — | 기본 출력 파일명 템플릿 |
| `requestTimeoutMs` | number | `60000` | 요청 타임아웃 (ms) |
| `maxRetries` | number | `3` | GET만 재시도 (0–10). 생성 POST는 재전송하지 않음 |
| `manifestEnabled` | boolean | — | 개별 생성 시 manifest 로깅 활성화 |
| `debug` | boolean | `false` | 디버그 로깅 활성화 |

## 글로벌 옵션

```
--debug          디버그 로깅 활성화
--config <path>  설정 파일 경로 지정
```

## 커맨드

### `generate` — 텍스트-이미지 생성

텍스트 프롬프트로 이미지를 생성한다.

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

| 옵션 | 필수 | 기본값 | 설명 |
|------|------|--------|------|
| `--prompt <text>` | ✅ | — | 프롬프트 텍스트 |
| `--negative <text>` | | — | 네거티브 프롬프트 |
| `--model <id>` | | 설정값 | 모델 ID |
| `--sampler <id>` | | 설정값 | 샘플러 ID |
| `--width <number>` | | `1024` | 이미지 너비 (64의 배수) |
| `--height <number>` | | `1024` | 이미지 높이 (64의 배수) |
| `--steps <number>` | | `28` (V5 23/14) | 샘플링 스텝 수 (1–50) |
| `--scale <number>` | | `5` (V5 7) | CFG 스케일 |
| `--seed <number>` | | 랜덤 | 시드 (0–4294967295) |
| `--out <dir>` | | 설정값 | 출력 디렉토리 |
| `--preset <name>` | | — | 저장된 프리셋 로드 |
| `--prompts <file>` | | — | 프롬프트 파일 (줄 단위) |
| `--models <ids>` | | — | 쉼표 구분 모델 ID (매트릭스 배치) |
| `--samplers <ids>` | | — | 쉼표 구분 샘플러 ID (매트릭스 배치) |
| `--concurrency <n>` | | `1` | 동시 요청 수 |
| `--output-template <tpl>` | | 설정값 | 출력 파일명 템플릿 |
| `--dry-run` | | — | API 호출 없이 검증만 수행 |

`--prompt` 또는 `--prompts` 중 하나는 필수.

#### 배치 생성

두 건 이상은 전송 전에 터미널에서 각 작업을 확인해야 한다. 한 건이라도 거절하면 전체가 취소된다. [공식 API 사용 지침](https://image.novelai.net/docs/)에 따라 무인 실행을 피하고, 미리보기에는 `--dry-run`을 사용한다.

프롬프트 파일로 매트릭스 조합 일괄 생성:

```bash
# 2개 모델 × 2개 샘플러 × 프롬프트 파일의 모든 조합 생성
nai generate \
  --prompts prompts.txt \
  --models nai-diffusion-4-5-curated,nai-diffusion-3 \
  --samplers k_euler,k_dpmpp_2m \
  --concurrency 2

# 조합 미리보기 (API 호출 없음)
nai generate --prompts prompts.txt --models v5-curated,v5-full --dry-run
```

#### 출력 템플릿

템플릿 변수로 출력 파일명 커스터마이징:

```bash
nai generate --prompt "1girl" --output-template "{date}_{model}_{seed}_{index}.png"
```

사용 가능 변수: `{date}`, `{model}`, `{seed}`, `{index}`, `{prompt}`, `{sampler}`.

### `preset` — 프리셋 관리

생성 옵션을 저장하고 재사용한다.

```bash
# 프리셋 저장
nai preset save my-style --model nai-diffusion-4-5-curated --width 832 --height 1216 --steps 28

# 프리셋 목록
nai preset list

# 프리셋 내용 보기
nai preset show my-style

# 프리셋 사용 (CLI 플래그가 프리셋 값보다 우선)
nai generate --preset my-style --prompt "1girl, blue hair"

nai preset delete my-style
```

프리셋은 `~/.config/nai-cli/presets/*.json`에 저장된다.

### `img2img` — 이미지-이미지 변환

입력 이미지와 프롬프트를 기반으로 이미지를 생성한다.

```bash
nai img2img \
  --image input.png \
  --prompt "1girl, blue hair, school uniform" \
  --strength 0.7 \
  --noise 0.1 \
  --out ./outputs/
```

| 옵션 | 필수 | 기본값 | 설명 |
|------|------|--------|------|
| `--image <path>` | ✅ | — | 입력 이미지 경로 |
| `--prompt <text>` | ✅ | — | 프롬프트 텍스트 |
| `--strength <number>` | ✅ | — | 변환 강도 (0–1) |
| `--noise <number>` | ✅ | — | 노이즈 양 (0–1) |
| `--negative <text>` | | — | 네거티브 프롬프트 |
| `--model <id>` | | 설정값 | 모델 ID |
| `--sampler <id>` | | 설정값 | 샘플러 ID |
| `--width <number>` | | 원본 | 이미지 너비 |
| `--height <number>` | | 원본 | 이미지 높이 |
| `--steps <number>` | | `28` (V5 23/14) | 샘플링 스텝 수 |
| `--scale <number>` | | `5` (V5 7) | CFG 스케일 |
| `--seed <number>` | | 랜덤 | 시드 |
| `--out <dir>` | | 설정값 | 출력 디렉토리 |

### `inpaint` — 인페인팅

마스크의 흰 영역을 다시 그린다. 원본과 마스크, 출력 크기는 모두 같아야 한다.

```bash
nai inpaint \
  --image input.png \
  --mask mask.png \
  --prompt "red eyes" \
  --strength 0.7 \
  --out ./outputs/
```

| 옵션 | 필수 | 기본값 | 설명 |
|------|------|--------|------|
| `--image <path>` | ✅ | — | 입력 이미지 경로 |
| `--mask <path>` | ✅ | — | 마스크 이미지 경로 |
| `--prompt <text>` | ✅ | — | 프롬프트 텍스트 |
| `--strength <number>` | ✅ | — | 인페인팅 강도 (0–1) |
| `--negative <text>` | | — | 네거티브 프롬프트 |
| `--model <id>` | | 설정값 | 모델 ID |
| `--sampler <id>` | | 설정값 | 샘플러 ID |
| `--width <number>` | | 원본 | 이미지 너비 |
| `--height <number>` | | 원본 | 이미지 높이 |
| `--steps <number>` | | `28` (V5 23/14) | 샘플링 스텝 수 |
| `--scale <number>` | | `5` (V5 7) | CFG 스케일 |
| `--seed <number>` | | 랜덤 | 시드 |
| `--out <dir>` | | 설정값 | 출력 디렉토리 |

### `upscale` — 업스케일

이미지 해상도를 높인다.

```bash
nai upscale --image input.png --blur 0 --out ./outputs/
```

| 옵션 | 필수 | 기본값 | 설명 |
|------|------|--------|------|
| `--image <path>` | ✅ | — | 입력 이미지 경로 |
| `--model <id>` | | `v5-curated` | 업스케일 모델이 배율을 결정한다. 기존 `--scale`은 삭제한다. |
| `--blur <number>` | | `0` | 0, 0.30, 0.35, 0.40, 0.45, 0.50 |
| `--out <dir>` | | 설정값 | 출력 디렉토리 |

### `suggest-tags` — 태그 추천

프롬프트에 어울리는 태그를 추천받는다.

```bash
# JSON 출력 (기본)
nai suggest-tags --prompt "1girl, blue hair"

# 테이블 출력 + 일본어 태그
nai suggest-tags --prompt "1girl" --format table --lang jp
```

| 옵션 | 필수 | 기본값 | 설명 |
|------|------|--------|------|
| `--prompt <text>` | ✅ | — | 프롬프트 텍스트 |
| `--model <id>` | | 설정값 | 모델 ID |
| `--lang <code>` | | — | 태그 언어 (`en` 또는 `jp`) |
| `--format <type>` | | `json` | 출력 형식 (`json` 또는 `table`) |

### `config` — 설정 관리

```bash
printf '%s' "$NAI_API_TOKEN" | nai config set-token --stdin   # API 토큰 저장
nai config show                # 설정 확인 (토큰 마스킹)
nai config validate            # 설정 파일 검증
```

## 지원 모델

| 모델 | ID |
|------|-----|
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

V4/V4.5/V5 모델은 자동으로 V4 프롬프트 구조(`v4_prompt`)를 사용한다.

## 샘플러

`k_euler`, `k_euler_ancestral`, `k_dpmpp_2s_ancestral`, `k_dpmpp_2m`, `k_dpmpp_sde`, `ddim`

## 출력

- 이미지: `<model>-seed-<seed>-img-<n>.png` / `.webp` (또는 커스텀 템플릿)
- 메타데이터: `<model>-seed-<seed>-img-<n>.json`

기본 출력 디렉토리는 `./outputs/` (설정에서 변경 가능).

출력 JSON에는 프롬프트와 생성 설정이 포함된다. 입력 이미지와 마스크 원본은 제외한다. 같은 이름을 이미 사용 중이면 파일명에 번호를 붙인다.

### Manifest 로깅

배치 실행 시 output 디렉토리에 `manifest.jsonl`이 자동 생성된다. 각 줄에 기록되는 정보:

```json
{"prompt":"...","model":"...","sampler":"...","seed":123,"filename":"out.png","success":true,"timestamp":"2026-02-18T00:00:00.000Z"}
```

개별 생성(non-batch)에서도 manifest에 기록하려면 설정에서 활성화:

```json
{ "manifestEnabled": true }
```

## 라이선스

MIT
