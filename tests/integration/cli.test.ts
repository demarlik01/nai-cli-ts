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
      await run(
        "generate",
        "--preset",
        "test",
        "--model",
        "v5-curated",
        "--prompt",
        "cat",
        "--dry-run",
      ),
    ).toBe(0);
    expect(JSON.parse(log.at(-1)!).model).toBe("nai-diffusion-5-curated");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("generation", () => {
  it("separates character prompts before the text block and preserves pipes inside it", async () => {
    expect(
      await run("generate", "--prompt", "pets | cat | dog Text: left | right", "--dry-run"),
    ).toBe(0);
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
    expect(JSON.parse(await readFile(path.join(out, "花-0.json"), "utf8")).responseKind).toBe(
      "json",
    );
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

describe("Precise Reference", () => {
  it("resolves paths relative to the list, matches array order, and redacts resized inputs", async () => {
    const file = path.join(root, "refs.json");
    const refs = [
      { type: "style", strength: 2 },
      { type: "outfit" },
      { type: "character", sameOutfit: true },
      { type: "character&style", sameOutfit: false, strength: 0 },
    ];
    await writeFile(file, JSON.stringify(refs.map((r) => ({ ...r, image: "input.png" }))));
    const args = [
      "generate",
      "--prompt",
      "test",
      "--references",
      file,
      "--out",
      out,
      "--model",
      "v5-full",
    ];
    expect(await run(...args, "--dry-run")).toBe(0);
    expect(JSON.parse(log[0]!).parameters.director_reference_images).toBeUndefined();
    expect(errors.join(" ")).toContain("+20 Anlas");
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(stat(out)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await run(...args)).toBe(0);
    const params = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).parameters;
    expect(params.director_reference_descriptions.map((d: any) => d.caption.base_caption)).toEqual([
      "style",
      "costume",
      "character_mainoutfit",
      "character&style_anyoutfit",
    ]);
    expect(params.director_reference_information_extracted).toEqual([1, 1, 1, 1]);
    expect(params.director_reference_strength_values).toEqual([2, 1, 1, 0]);
    expect(params.director_reference_secondary_strength_values).toEqual([0, 0, 0, 0]);
    expect(params.director_reference_images).toHaveLength(4);
    const bytes = Buffer.from(params.director_reference_images[0], "base64");
    expect(bytes.readUInt32BE(16)).toBeLessThan(bytes.readUInt32BE(20));
    const meta = await readFile(log.at(-1)!, "utf8");
    expect(meta).not.toContain("director_reference_images");
    expect(meta).not.toContain(params.director_reference_images[0]);
    expect(meta).not.toContain(input);
  });

  it("uses V4.5 padded canvases and fidelity after the V5 Curated inpaint fallback", async () => {
    const args = [
      "inpaint",
      "--image",
      input,
      "--mask",
      input,
      "--strength",
      "0.4",
      "--prompt",
      "a",
      "--reference",
      input,
      "--out",
      out,
    ];
    expect(await run(...args, "--model", "v5-full")).toBe(1);
    expect(await run(...args, "--model", "v5-curated", "--reference-type", "outfit")).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await run(...args, "--model", "v5-curated", "--fidelity", "0.75")).toBe(0);
    const params = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).parameters;
    expect(params.director_reference_secondary_strength_values).toEqual([0.25]);
    const bytes = Buffer.from(params.director_reference_images[0], "base64");
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1024, 1536]);
    expect(await readFile(log.at(-1)!, "utf8")).not.toContain(png.toString("base64"));
  });

  it.each([
    ["--model", "v5-full-medium"],
    ["--model", "nai-diffusion-4-full"],
    ["--model", "v5-full", "--fidelity", "0.8"],
    ["--model", "v5-full", "--reference-strength", "5.1"],
    ["--reference-strength", "1.4"],
    ["--reference-type", "outfit"],
    ["--reference-type", "unknown"],
    ["--vibe", "wrong"],
    ["--references", "wrong"],
  ])("rejects invalid reference options %# before spending", async (...args) => {
    expect(
      await run("generate", "--prompt", "test", "--reference", input, "--out", out, ...args),
    ).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates a mixed batch before asking for approval", async () => {
    expect(
      await run(
        "generate",
        "--prompt",
        "test",
        "--reference",
        input,
        "--models",
        "v5-full,v5-full-medium",
        "--out",
        out,
      ),
    ).toBe(1);
    expect(errors.join("")).toContain("Medium");
    expect(question).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Vibe Transfer", () => {
  it("encodes once, reuses a private file and sends no binary in dry runs or sidecars", async () => {
    const args = [
      "vibe",
      "encode",
      "--image",
      input,
      "--out",
      out,
      "--information-extracted",
      "0.7",
    ];
    expect(await run(...args, "--dry-run")).toBe(0);
    expect(log[0]).not.toContain(png.toString("base64"));
    expect(await run(...args, "--model", "v5-curated")).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    const encoded = Buffer.from("a reusable mock vibe");
    fetchMock.mockResolvedValueOnce(
      new Response(encoded, { headers: { "content-type": "application/octet-stream" } }),
    );
    expect(await run(...args)).toBe(0);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toMatch(/\/ai\/encode-vibe$/);
    expect(init?.headers).toMatchObject({ Accept: expect.stringContaining("binary") });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      image: png.toString("base64"),
      information_extracted: 0.7,
    });
    const file = log.at(-1)!;
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await run(...args)).toBe(0);
    expect(log.at(-1)).toBe(file);
    expect(errors.join("")).toContain("Reusing");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const json = await readFile(file, "utf8");
    expect(json).not.toContain(png.toString("base64"));
    expect(JSON.parse(json)).toMatchObject({
      informationExtracted: 0.7,
      model: "nai-diffusion-4-5-curated",
      encoding: encoded.toString("base64"),
    });
    const reuse = [
      "generate",
      "--out",
      out,
      "--vibe",
      file,
      "--vibe-strength",
      "0.3",
      "--prompt",
      "art",
    ];
    expect(await run(...reuse, "--dry-run")).toBe(0);
    expect(
      await run(...reuse, "--models", "nai-diffusion-4-5-curated,nai-diffusion-4-5-full"),
    ).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await run(...reuse)).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body)).parameters).toMatchObject({
      reference_image_multiple: [encoded.toString("base64")],
      reference_strength_multiple: [0.3],
      reference_information_extracted_multiple: [0.7],
    });
    const list = path.join(out, "vibes.json");
    await writeFile(
      list,
      JSON.stringify(
        Array.from({ length: 5 }, () => ({ file: path.basename(file), strength: 0.2 })),
      ),
    );
    const meta = await readFile(log.at(-1)!, "utf8");
    expect(await run("generate", "--prompt", "a", "--vibes", list, "--dry-run")).toBe(0);
    expect(errors.join("")).toContain("+2 Anlas");
    expect(JSON.parse(log.at(-1)!).parameters.reference_strength_multiple).toHaveLength(5);
    expect(log.join("") + errors.join("") + meta).not.toContain(encoded.toString("base64"));
    expect(meta).not.toContain("reference_image_multiple");
  });

  it("rejects invalid binary responses, invalid input and orphan settings", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: "no image" }));
    expect(await run("vibe", "encode", "--image", input, "--out", out)).toBe(1);
    expect(await readdir(out)).toEqual([]);
    for (const args of [
      ["--vibe-strength", "0.1"],
      ["--fidelity", "0.8"],
      ["--vibe", input],
      ["--reference-type", "style"],
    ])
      expect(await run("generate", "--prompt", "a", "--out", out, ...args)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Director Tools and streaming", () => {
  it.each(["lineart", "sketch", "declutter", "declutter-keep-bubbles", "bg-removal"])(
    "validates and saves %s outputs without overwriting",
    async (tool) => {
      const args = ["augment", tool, "--image", input, "--out", out];
      expect(await run(...args, "--dry-run")).toBe(0);
      expect(JSON.parse(log[0]!)).toEqual({ req_type: tool, width: 64, height: 128 });
      expect(await run(...args, "--defry", "1")).toBe(1);
      expect(fetchMock).not.toHaveBeenCalled();
      const entry = { image: png.toString("base64") };
      fetchMock.mockResolvedValueOnce(Response.json({ images: [entry, entry] }));
      expect(await run(...args)).toBe(0);
      expect(fetchMock.mock.calls[0]![0]).toMatch(/\/ai\/augment-image$/);
      expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toMatchObject({
        req_type: tool,
        image: entry.image,
      });
      const names = [1, 2].map((i) => `input-${tool}-${i}.png`);
      expect(await readdir(out)).toEqual(names);
    },
  );

  it("applies tool-specific emotion and colorize parameters", async () => {
    const args = ["--image", input, "--prompt", "blue", "--defry", "2", "--dry-run"];
    expect(await run("augment", "emotion", ...args)).toBe(1);
    expect(await run("augment", "colorize", ...args, "--emotion", "happy")).toBe(1);
    expect(await run("augment", "colorize", ...args, "--defry", "6")).toBe(1);
    expect(await run("augment", "emotion", ...args, "--emotion", "Happy")).toBe(0);
    expect(JSON.parse(log[0]!)).toMatchObject({
      req_type: "emotion",
      defry: 2,
      prompt: "happy;;blue",
    });
    expect(await run("augment", "colorize", ...args)).toBe(0);
    expect(JSON.parse(log[1]!)).toMatchObject({ req_type: "colorize", defry: 2, prompt: "blue" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps previews off stdout and saves just the final image and sidecar", async () => {
    const data =
      'data: {"type":"intermediate","step":5,"image":"secret"}\n\n' +
      `data: {"type":"final","image":"${png.toString("base64")}"}\n\n`;
    const args = ["generate", "--stream", "--out", out, "--prompt", "apple"];
    expect(await run(...args, "--dry-run")).toBe(0);
    expect(JSON.parse(log.pop()!).parameters.stream).toBe("sse");
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(
      new Response(data, { headers: { "content-type": "text/event-stream" } }),
    );
    expect(await run(...args)).toBe(0);
    expect(fetchMock.mock.calls[0]![0]).toMatch(/\/ai\/generate-image-stream$/);
    expect(fetchMock.mock.calls[0]![1]?.headers).toMatchObject({ Accept: "text/event-stream" });
    expect(errors.join("")).toContain("Step 5/28");
    expect(log).toHaveLength(2);
    expect(await readFile(log[0]!)).toEqual(png);
    expect(log.join("") + errors.join("") + (await readFile(log[1]!, "utf8"))).not.toContain(
      "secret",
    );
  });
});

it("avoids charging again when another encode reserved the path", async () => {
  const args = ["vibe", "encode", "--image", input, "--out", root];
  expect(await run(...args, "--dry-run")).toBe(0);
  const file = JSON.parse(log[0]!).output;
  await writeFile(file, "");
  expect(await run(...args)).toBe(1);
  expect(errors.join("")).toContain(file);
  expect(errors.join("")).toContain("nai usage");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("accepts a complete unpadded final PNG with trailing bytes", async () => {
  const saved = Buffer.concat([png, Buffer.from("extra")]);
  const frame = JSON.stringify({
    type: "final",
    image: saved.toString("base64").replace(/=+$/, ""),
  });
  fetchMock.mockResolvedValueOnce(
    new Response("data: " + frame, { headers: { "content-type": "text/event-stream" } }),
  );
  expect(await run("generate", "--prompt", "apple", "--stream", "--out", out)).toBe(0);
  expect(await readFile(log[0]!)).toEqual(saved);
});
