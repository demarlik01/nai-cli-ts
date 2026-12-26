import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { saveImage } from "../../src/core/output.js";

describe("output reservation", () => {
  let dir: string;
  let base: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "nai-reserve-"));
    base = path.join(dir, "same");
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("preserves all image and metadata pairs under contention", async () => {
    const artifacts = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        saveImage(base, ".png", Buffer.from(String(i)), JSON.stringify({ i })),
      ),
    );
    expect(new Set(artifacts.map((r) => r.imagePath)).size).toBe(12);
    for (const [i, artifact] of artifacts.entries()) {
      expect(await readFile(artifact.imagePath, "utf8")).toBe(String(i));
      expect(JSON.parse(await readFile(artifact.metadataPath, "utf8"))).toEqual({ i });
    }
  });
  it.each([".png", ".json"])(
    "preserves a preexisting %s and releases incomplete reservations",
    async (ext) => {
      await writeFile(base + ext, "original");
      const result = await saveImage(base, ".png", Buffer.from("new"), "{}");
      expect(result.imagePath).toBe(base + "-1.png");
      expect(await readFile(base + ext, "utf8")).toBe("original");
      expect(await readdir(dir)).toHaveLength(3);
    },
  );
});
