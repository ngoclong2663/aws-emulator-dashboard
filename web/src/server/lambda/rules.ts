import "server-only";

import type { TPermission } from "@/features/lambda/types";
import { RUNTIMES } from "@/features/lambda/schemas/lambda-schemas";

/** A bucket holds at most 64 MiB, so no zip in S3 is bigger. */
export const MAX_S3_ZIP_BYTES = 64 * 1024 * 1024;
/** The end of a zip in S3 that is read to find its file names. */
export const ZIP_TAIL_BYTES = 1024 * 1024;

export const runnable = (runtime: string | null | undefined) => (RUNTIMES as readonly string[]).includes(runtime ?? "");

export class NotZip extends Error {}

/**
 * The file names in a zip, from its central directory. `bytes` may be only the end of the file, starting at `start`.
 * null: a zip whose names aren't in `bytes` (or a ZIP64 one). Throws NotZip.
 */
export function zipNames(bytes: Uint8Array, start: number): string[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => {
    if (at + 2 > bytes.length) throw new NotZip();
    return view.getUint16(at, true);
  };
  const u32 = (at: number) => {
    if (at + 4 > bytes.length) throw new NotZip();
    return view.getUint32(at, true);
  };
  if (bytes.length < 22) throw new NotZip();
  const lowest = Math.max(0, bytes.length - 22 - 65_535);
  let end = -1;
  for (let i = bytes.length - 22; i >= lowest; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new NotZip();
  const count = u16(end + 10);
  const offset = u32(end + 16);
  if (count === 0xffff || offset === 0xffffffff) return null;
  if (offset < start) return null;
  let at = offset - start;
  const names: string[] = [];
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (u32(at) !== 0x02014b50) throw new NotZip();
    const nameLength = u16(at + 28);
    const extra = u16(at + 30);
    const comment = u16(at + 32);
    if (at + 46 + nameLength > bytes.length) throw new NotZip();
    names.push(decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)));
    at += 46 + nameLength + extra + comment;
  }
  return names;
}

/** The files that may hold the handler's code. null: the handler isn't `file.function`. */
export function handlerFiles(runtime: string, handler: string): string[] | null {
  const dot = handler.lastIndexOf(".");
  if (dot <= 0 || dot === handler.length - 1) return null;
  const file = handler.slice(0, dot);
  if (runtime.startsWith("python")) {
    const path = file.replaceAll(".", "/");
    return [`${path}.py`, `${path}/__init__.py`];
  }
  return ["js", "mjs", "cjs"].map((ext) => `${file}.${ext}`);
}

const texts = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** IAM returns trust policies URL-encoded. True when Lambda may assume the role. */
export function trustsLambda(raw: string): boolean {
  let doc: { Statement?: unknown };
  try {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {}
    doc = JSON.parse(decoded) as { Statement?: unknown };
  } catch {
    return false;
  }
  const statements = Array.isArray(doc?.Statement) ? doc.Statement : doc?.Statement === undefined ? [] : [doc.Statement];
  return statements.some((s: Record<string, unknown> | null) => {
    if (typeof s !== "object" || s === null) return false;
    const assumes = texts(s.Action).some((a) => ["sts:assumerole", "sts:*", "*"].includes(a.toLowerCase()));
    const services = texts((s.Principal as Record<string, unknown> | undefined)?.Service);
    return s.Effect === "Allow" && assumes && services.includes("lambda.amazonaws.com");
  });
}

/** The ARN of a rule: the default bus leaves its name out. */
export function ruleArn(functionArn: string, bus: string, rule: string): string {
  const [, , , region = "", account = ""] = functionArn.split(":");
  return `arn:aws:events:${region}:${account}:rule/${bus === "default" ? rule : `${bus}/${rule}`}`;
}

export const accountOf = (arn: string) => arn.split(":")[4] ?? "";

/** The statements of a resource policy, for display. */
export function permissions(policy: string | undefined): TPermission[] {
  if (!policy) return [];
  let doc: { Statement?: unknown };
  try {
    doc = JSON.parse(policy) as { Statement?: unknown };
  } catch {
    return [];
  }
  const statements = Array.isArray(doc?.Statement) ? doc.Statement : doc?.Statement === undefined ? [] : [doc.Statement];
  return statements.map((s: Record<string, unknown>) => {
    const p = s?.Principal;
    const principal = typeof p === "string" ? p : typeof p === "object" && p !== null ? Object.values(p).flatMap(texts).join(", ") : "";
    let sourceArn: string | null = null;
    const condition = s?.Condition;
    if (typeof condition === "object" && condition !== null) {
      for (const tests of Object.values(condition)) {
        if (typeof tests !== "object" || tests === null) continue;
        const found = Object.entries(tests).find(([k]) => k.toLowerCase() === "aws:sourcearn");
        if (found) {
          sourceArn = typeof found[1] === "string" ? found[1] : null;
          break;
        }
      }
    }
    return { sid: typeof s?.Sid === "string" ? s.Sid : null, principal, sourceArn };
  });
}
