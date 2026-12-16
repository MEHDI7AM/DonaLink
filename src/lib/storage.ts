/**
 * Object storage abstraction. The shipped driver writes to local disk (UPLOAD_DIR) — mount a
 * persistent volume there in production. To use S3 / Supabase Storage, implement the same
 * three methods and switch the exported `storage`; nothing else in the app touches the filesystem.
 *
 * Keys are generated server-side (never from user input) and are additionally checked against
 * path traversal here.
 */
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "./env";

export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

function resolveKey(key: string): string {
  const root = path.resolve(env.uploadDir);
  const full = path.resolve(root, key);
  if (!/^[a-zA-Z0-9/_.-]+$/.test(key) || key.includes("..") || !full.startsWith(root + path.sep)) {
    throw new Error("Invalid storage key");
  }
  return full;
}

export const localStorageDriver: Storage = {
  async put(key, data) {
    const full = resolveKey(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data, { mode: 0o640 });
  },
  async get(key) {
    try {
      return await readFile(resolveKey(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  },
  async delete(key) {
    await rm(resolveKey(key), { force: true });
  },
};

export async function storageExists(key: string): Promise<boolean> {
  try {
    await stat(resolveKey(key));
    return true;
  } catch {
    return false;
  }
}

export const storage: Storage = localStorageDriver;
