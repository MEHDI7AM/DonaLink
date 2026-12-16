/**
 * Upload validation + optimisation.
 * - the real format is detected from the bytes (sharp/libvips), never from the file name or the
 *   browser-supplied MIME type;
 * - only JPEG, PNG and WebP are accepted; size and pixel counts are bounded;
 * - EXIF metadata (including GPS position!) is stripped, orientation is applied;
 * - a 1600 px display copy and a 480 px thumbnail are produced as WebP.
 */
import sharp, { type Metadata } from "sharp";
import { limits } from "./env";

export class ImageError extends Error {}

const ALLOWED = new Set(["jpeg", "png", "webp"]);

export type ProcessedImage = {
  main: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
  originalBytes: number;
};

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  if (input.length === 0) throw new ImageError("This file is empty.");
  if (input.length > limits.maxImageBytes) {
    throw new ImageError(`This photo is too large (max ${Math.round(limits.maxImageBytes / 1024 / 1024)} MB).`);
  }
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: 80_000_000 }).metadata();
  } catch {
    throw new ImageError("This file is not a readable image. Please use a JPEG, PNG or WebP photo.");
  }
  if (!meta.format || !ALLOWED.has(meta.format)) {
    throw new ImageError("Only JPEG, PNG and WebP photos are accepted.");
  }
  if (!meta.width || !meta.height || meta.width < 50 || meta.height < 50) {
    throw new ImageError("This image is too small to be useful.");
  }

  const base = () => sharp(input, { limitInputPixels: 80_000_000 }).rotate(); // rotate() applies EXIF orientation; output has no metadata
  const mainPipeline = base().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 });
  const { data: main, info } = await mainPipeline.toBuffer({ resolveWithObject: true });
  const thumb = await base().resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();

  return { main, thumb, width: info.width, height: info.height, originalBytes: input.length };
}
