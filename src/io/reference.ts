import { loadImageFile, readImageDimensions } from "./image.js";

// Pick a nearby aspect ratio from standard one-megapixel sizes for V5.
// V4.5 uses one of three larger canvases with black padding instead.
function canvas(ratio: number, v5: boolean) {
  const sizes: [number, number][] = v5
    ? [
        [1024, 1024],
        [960, 1088],
        [896, 1152],
        [832, 1216],
        [768, 1344],
        [704, 1472],
        [640, 1600],
        [576, 1792],
        [512, 2048],
      ]
    : [
        [1472, 1472],
        [1024, 1536],
      ];
  const score = ([w, h]: [number, number]) => Math.abs(Math.log(w / h / Math.min(ratio, 1 / ratio)));
  const [w, h] = sizes.reduce((a, b) => (score(a) <= score(b) ? a : b));
  return ratio > 1 ? { width: h, height: w } : { width: w, height: h };
}

export async function prepareReference(file: string, v5: boolean) {
  const bytes = await loadImageFile(file);
  readImageDimensions(bytes);
  const { default: sharp } = await import("sharp");
  const image = sharp(bytes, { limitInputPixels: 64_000_000 }).autoOrient();
  const { width, height } = (await image.metadata()).autoOrient;
  const size = canvas(width / height, v5);
  const ratio = width / height / (size.width / size.height);
  if (v5 && Math.min(ratio, 1 / ratio) < 0.85) {
    console.error("V5 will center-crop more than 15% of a reference. Consider cropping it first.");
  }
  if (!v5) image.flatten({ background: "black" });
  const result = await image
    .resize({
      ...size,
      fit: v5 ? "cover" : "contain",
      background: "black",
    })
    .png()
    .toBuffer();
  return result.toString("base64");
}
