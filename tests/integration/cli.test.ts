import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { main } from "../../src/cli.js";

const question = vi.hoisted(() => vi.fn());
vi.mock("node:readline/promises", () => ({
  createInterface: () => ({ question, close: () => {} }),
}));

// A 64 x 128 grayscale PNG.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAACACAAAAACe6jC2AAAAH0lEQVR4nO3BMQEAAADCoPVPbQhfoAAAAAAAAAAAPgMggAABs+ZiYwAAAABJRU5ErkJggg==",
  "base64",
);
const fetchMock = vi.fn<typeof fetch>();
const log: string[] = [];
const errors: string[] = [];
let root: string, config: string, out: string, input: string;
const run = (...args: string[]) => main(["node", "nai", "--config", config, ...args]);

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "nai-cli-"));
  config = path.join(root, "config.json");
  out = path.join(root, "out");
  input = path.join(root, "input.png");
  await writeFile(input, png);
  vi.stubEnv("XDG_CONFIG_HOME", root);
  vi.stubEnv("NAI_API_TOKEN", "test-only");
  vi.stubGlobal(
    "fetch",
    fetchMock.mockReset().mockImplementation(async () => new Response(png)),
  );
  log.length = errors.length = 0;
  question.mockReset();
  vi.spyOn(console, "log").mockImplementation((...args) => {
    log.push(args.join(" "));
  });
  vi.spyOn(console, "error").mockImplementation((...args) => {
    errors.push(args.join(" "));
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe("settings and local commands", () => {
  it("validates without ever persisting the environment token", async () => {
    expect(await run("config", "validate")).toBe(0);
    await expect(stat(config)).rejects.toMatchObject({ code: "ENOENT" });
    const original = '{"apiToken":"on-disk"}';
    await writeFile(config, original);
    expect(await run("config", "validate")).toBe(0);
    expect(await readFile(config, "utf8")).toBe(original);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves an existing config symlink and restricts the target to its owner", async () => {
    const target = path.join(root, "target.json");
    await writeFile(target, "{}");
    await symlink(target, config);
    expect(await run("config", "set-token", "explicit-token")).toBe(0);
    expect(JSON.parse(await readFile(target, "utf8")).apiToken).toBe("explicit-token");
    expect((await stat(config)).mode & 0o777).toBe(0o600);
    expect(log.join("")).not.toContain("explicit-token");
  });

  it("lists profiles and resolves a V5 config without a token", async () => {
    vi.stubEnv("NAI_API_TOKEN", "");
    expect(await run("models", "--json")).toBe(0);
    expect(JSON.parse(log[0]!)).toContainEqual(
      expect.objectContaining({ alias: "v5-full", maxCharacters: 22 }),
    );
    await writeFile(config, JSON.stringify({ defaultModel: "v5-curated" }));
    expect(await run("generate", "--prompt", "a", "--dry-run")).toBe(0);
    expect(JSON.parse(log.at(-1)!).model).toBe("nai-diffusion-5-curated");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("applies preset defaults and explicit overrides including effort", async () => {
    expect(
      await run(
        "preset",
        "save",
        "test",
        "--model",
        "v5-full",
        "--effort",
        "medium",
        "--transparent",
        "--format",
        "webp",
        "--scale",
        "6",
      ),
    ).toBe(0);
    expect(
      await run(
        "generate",
        "--preset",
        "test",
        "--prompt",
        "cat",
        "--scale",
        "4",
        "--text",
        "こんにちは",
        "--dry-run",
      ),
    ).toBe(0);
    const payload = JSON.parse(log.at(-1)!);
    expect(payload.model).toBe("nai-diffusion-5-full-medium");
    expect(payload.parameters).toMatchObject({
      params_version: 4,
      steps: 14,
      scale: 4,
      sampler: "k_euler_ancestral",
      straight_alpha: true,
      tag_hint_transparent_background: true,
      image_format: "webp",
    });
    expect(payload.input).toMatch(/has alpha\nText: こんにちは$/);
    expect(payload.parameters.v4_prompt.caption.base_caption).toBe(payload.input);
    expect(
      await run("generate", "--preset", "test", "--model", "v5-curated", "--prompt", "cat", "--dry-run"),
    ).toBe(0);
    expect(JSON.parse(log.at(-1)!).model).toBe("nai-diffusion-5-curated");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("generation", () => {
  it("separates character prompts before the text block and preserves pipes inside it", async () => {
    expect(await run("generate", "--prompt", "pets | cat | dog Text: left | right", "--dry-run")).toBe(
      0,
    );
    const p = JSON.parse(log[0]!);
    expect(p.input).toBe("pets\nText: left | right");
    expect(p.parameters.v4_prompt.caption.char_captions).toHaveLength(2);
  });

  it.each([".", "한".repeat(50)])("validates rendered filenames before sending", async (prompt) => {
    expect(
      await run(
        "generate",
        "--prompt",
        prompt,
        "--output-template",
        prompt === "." ? "{prompt}" : "{prompt}-{prompt}",
        "--out",
        out,
      ),
    ).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["yes", "no"])("stops sending on failure or refusal (%s)", async (answer) => {
    const tty = process.stdin.isTTY;
    question.mockResolvedValue(answer);
    fetchMock.mockResolvedValueOnce(Response.json({ message: "busy" }, { status: 429 }));
    try {
      process.stdin.isTTY = true;
      expect(
        await run("generate", "--models", "v5-curated,v5-full", "--prompt", "test", "--out", out),
      ).toBe(1);
      expect(fetchMock).toHaveBeenCalledTimes(answer === "yes" ? 1 : 0);
      expect(question).toHaveBeenCalledTimes(answer === "yes" ? 2 : 1);
      if (answer === "yes") expect(log.join("")).toContain("Not sent");
    } finally {
      process.stdin.isTTY = tty;
    }
  });

  it("rejects an inpaint size that would stretch the source", async () => {
    expect(
      await run(
        "inpaint",
        "--image",
        input,
        "--mask",
        input,
        "--strength",
        "1",
        "--width",
        "128",
        "--prompt",
        "apple",
        "--out",
        out,
      ),
    ).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the Medium infill ID with the V5 schema", async () => {
    expect(
      await run(
        "inpaint",
        "--image",
        input,
        "--mask",
        input,
        "--strength",
        "1",
        "--model",
        "v5-full",
        "--effort",
        "medium",
        "--prompt",
        "apple",
        "--dry-run",
      ),
    ).toBe(0);
    expect(JSON.parse(log[0]!)).toMatchObject({
      action: "infill",
      model: "nai-diffusion-5-full-medium-inpainting",
      parameters: { steps: 14, params_version: 4, sampler: "k_euler_ancestral" },
    });
  });

  it("uses identical dry-run and HTTP payloads, saves JSON image bytes and metadata", async () => {
    const args = [
      "generate",
      "--prompt",
      "花",
      "--model",
      "v5-full",
      "--seed",
      "0",
      "--out",
      out,
      "--cfg-rescale",
      "0.2",
      "--output-template",
      "{prompt}-{seed}",
    ];
    expect(await run(...args, "--dry-run")).toBe(0);
    const preview = JSON.parse(log[0]!);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(
      Response.json({ images: [{ image: png.toString("base64"), index: 0, seed: 0 }] }),
    );
    expect(await run(...args)).toBe(0);
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://image.novelai.net/ai/generate-image");
    expect(JSON.parse(String(options?.body))).toEqual(preview);
    expect(await readFile(path.join(out, "花-0.png"))).toEqual(png);
    expect(JSON.parse(await readFile(path.join(out, "花-0.json"), "utf8")).responseKind).toBe("json");
  });

  it("keeps coordinates and negatives aligned in a V5 prompt", async () => {
    const file = path.join(root, "chars.json");
    await writeFile(
      file,
      JSON.stringify([
        { prompt: "cat", x: 0, y: 1 },
        { prompt: "dog", negative: "spots", x: 0.8, y: 0.5 },
      ]),
    );
    expect(
      await run(
        "generate",
        "--prompt",
        "pets",
        "--model",
        "v5-curated",
        "--characters",
        file,
        "--dry-run",
      ),
    ).toBe(0);
    const p = JSON.parse(log[0]!).parameters;
    expect(p.v4_prompt.use_coords).toBe(true);
    expect(p.v4_prompt.caption.char_captions[0].centers).toEqual([{ x: 0, y: 1 }]);
    expect(p.v4_negative_prompt.caption.char_captions[1]).toEqual({
      char_caption: "spots",
      centers: [{ x: 0.8, y: 0.5 }],
    });
  });

  it.each([
    ["v5-full", 22],
    ["v5-curated", 22],
    ["nai-diffusion-4-5-full", 6],
  ] as const)("validates character limits for %s", async (model, n) => {
    const args = ["generate", "--model", model, "--dry-run", "--prompt"];
    const text = "crowd" + " | person".repeat(n);
    expect(await run(...args, text)).toBe(0);
    expect(JSON.parse(log[0]!).parameters.v4_prompt.caption.char_captions).toHaveLength(n);
    expect(await run(...args, text + "|extra")).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["--model", "v5-full", "--effort", "medium", "--negative", "bad"],
    ["--model", "v5-full-medium", "--steps", "23"],
    ["--model", "v5-full-medium", "--sampler", "k_euler"],
    ["--model", "v5-full-medium", "--cfg-rescale", "0.1"],
    ["--model", "v5-curated", "--effort", "medium"],
    ["--model", "nai-diffusion-3", "--transparent"],
    ["--models", "v5-full,unknown"],
    ["--steps", "28x"],
    ["--steps", "3.4"],
    ["--format", "jpeg"],
    ["--concurrency", "0"],
    ["--output-template", "../bad"],
  ])("rejects unsupported combinations before sending %s %s", async (...args) => {
    expect(await run("generate", "--prompt", "test", "--out", out, ...args)).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates all combinations before sending and requires confirmation for actual batches", async () => {
    const args = ["generate", "--models", "v5-full,v5-curated", "--prompt", "test", "--out", out];
    expect(await run(...args, "--dry-run")).toBe(0);
    expect(log).toHaveLength(2);
    const tty = process.stdin.isTTY;
    try {
      process.stdin.isTTY = false;
      expect(await run(...args)).toBe(1);
    } finally {
      process.stdin.isTTY = tty;
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["img2img", "inpaint"])("redacts %s in previews and stored metadata", async (mode) => {
    const args = [
      mode,
      "--model",
      "v5-full",
      "--image",
      input,
      "--strength",
      "0.75",
      "--out",
      out,
      "--prompt",
      "apple",
      ...(mode === "inpaint" ? ["--mask", input] : ["--noise", "0"]),
    ];
    expect(await run(...args, "--dry-run")).toBe(0);
    expect(log[0]).not.toContain(png.toString("base64"));
    expect(await run(...args)).toBe(0);
    const request = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(request.parameters).toMatchObject({ width: 64, height: 128 });
    expect(request.parameters.image).toBe(png.toString("base64"));
    if (mode === "inpaint") {
      expect(request.model).toBe("nai-diffusion-5-full-inpainting");
      expect(request.parameters.img2img.strength).toBe(0.75);
    }
    const metadata = await readFile(log.at(-1)!, "utf8");
    expect(metadata).not.toContain(png.toString("base64"));
    expect(metadata).not.toContain("test-only");
  });

  it("reports Curated fallback and applies the older model's limits", async () => {
    const args = [
      "inpaint",
      "--model",
      "v5-curated",
      "--prompt",
      "a",
      "--image",
      input,
      "--mask",
      input,
      "--strength",
      "0.5",
      "--dry-run",
    ];
    expect(await run(...args)).toBe(0);
    expect(JSON.parse(log[0]!).model).toBe("nai-diffusion-4-5-curated-inpainting");
    expect(errors.join("")).toContain("V4.5");
    expect(await run(...args, "--transparent")).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("other image API commands", () => {
  it("uses the current upscale endpoint and derives dimensions from the output", async () => {
    const args = ["upscale", "--image", input, "--out", out, "--blur", "0.35"];
    expect(await run(...args, "--scale", "4")).toBe(1);
    expect(await run(...args, "--dry-run")).toBe(0);
    expect(await run(...args, "--out", input)).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await run(...args)).toBe(0);
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://image.novelai.net/ai/upscale");
    expect(JSON.parse(String(options?.body))).toEqual({
      model: "nai-diffusion-5-curated",
      declared_blur_sigma: 0.35,
      image: png.toString("base64"),
    });
    expect(await readdir(out)).toEqual(["input-upscale-64x128.png"]);
  });

  it("uses JSON as the default tag format", async () => {
    const reply = { tags: [{ tag: "coffee", confidence: 0.99 }] };
    fetchMock.mockResolvedValueOnce(Response.json(reply));
    expect(await run("suggest-tags", "--model", "v5-curated", "--prompt", "cof")).toBe(0);
    expect(JSON.parse(log[0]!)).toEqual(reply);
    expect(fetchMock.mock.calls[0]![0]).toContain("model=nai-diffusion-5-curated");
  });

  it("reports missing usage and excludes unrelated billing fields", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        paymentProcessorData: "private",
        trainingStepsLeft: { fixedTrainingStepsLeft: 10, purchasedTrainingSteps: 1 },
      }),
    );
    expect(await run("usage", "--json")).toBe(0);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://image.novelai.net/user/subscription");
    expect(JSON.parse(log[0]!)).toEqual({ usage: null, anlas: 11 });
  });

  it("shows the usage fields when supplied without exposing payment data", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        paymentProcessorData: "private",
        usage: { percent: 0, isNegative: true, timeUntilNextPercent: 72 },
      }),
    );
    expect(await run("usage")).toBe(0);
    expect(log.join(" ")).toMatch(/exhausted.*72s/);
    expect(log.join(" ")).not.toContain("private");
  });
});
