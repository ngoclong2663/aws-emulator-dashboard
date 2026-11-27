import "server-only";

import { homedir } from "node:os";
import { join } from "node:path";

export type TEmulatorConfig = {
  host: string;
  port: number;
  region: string;
  endpoint: string;
  filesDir: string;
  credentialsFile: string;
  caFile: string;
  /** Largest file the console accepts for upload (files over 16 MiB go multipart). */
  maxUploadBytes: number;
};

/** The emulator rejects any request body over 16 MiB (measured on 1.0.635). */
export const EMULATOR_MAX_REQUEST_BYTES = 16 * 1024 * 1024;
/** The emulator keeps at most 1,000 objects per bucket (measured on 1.0.635). */
export const EMULATOR_MAX_OBJECTS_PER_BUCKET = 1000;

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function getEmulatorConfig(): TEmulatorConfig {
  // Keep 127.0.0.1: with "localhost" the SDK switches S3 to virtual-hosted
  // addressing (bucket.localhost) and the emulator's certificate rejects it.
  const host = process.env.EMULATOR_HOST ?? "127.0.0.1";
  const port = intFromEnv("EMULATOR_PORT", 9297);
  const region = process.env.EMULATOR_REGION ?? "us-east-1";
  const filesDir = process.env.EMULATOR_FILES_DIR ?? join(homedir(), ".aws", "emulator", String(port));

  return {
    host,
    port,
    region,
    endpoint: `https://${host}:${port}`,
    filesDir,
    credentialsFile: join(filesDir, "emulator_credentials"),
    caFile: join(filesDir, "ca.pem"),
    maxUploadBytes: intFromEnv("S3_MAX_UPLOAD_MB", 64) * 1024 * 1024,
  };
}
