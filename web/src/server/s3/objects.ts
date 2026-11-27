import "server-only";

import { Readable } from "node:stream";

import {
  DeleteObjectsCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";

import type {
  TDeleteObjectsResult,
  TListObjectsResponse,
  TObjectDetails,
  TObjectPreview,
  TUploadResult,
} from "@/features/s3/types";
import { getClients } from "@/server/emulator/clients";
import { EMULATOR_MAX_OBJECTS_PER_BUCKET } from "@/server/emulator/config";
import { ApiError } from "@/server/http/api-error";

import { countBucket } from "./buckets";

const PREVIEW_BYTES = 1024 * 1024;
const PART_SIZE = 8 * 1024 * 1024; // the emulator caps every request at 16 MiB

function lastSegment(path: string): string {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
}

export async function listObjects(params: {
  bucket: string;
  prefix: string;
  search: string;
  token?: string;
  limit: number;
}): Promise<TListObjectsResponse> {
  const { s3 } = await getClients();
  const page = await s3.send(
    new ListObjectsV2Command({
      Bucket: params.bucket,
      Prefix: params.prefix + params.search,
      Delimiter: "/",
      MaxKeys: params.limit,
      ContinuationToken: params.token,
    }),
  );
  return {
    bucket: params.bucket,
    prefix: params.prefix,
    folders: (page.CommonPrefixes ?? [])
      .map((p) => p.Prefix ?? "")
      .filter(Boolean)
      .map((prefix) => ({ prefix, name: lastSegment(prefix) })),
    objects: (page.Contents ?? [])
      // The folder marker of the current prefix is the folder itself, not a file in it.
      .filter((item) => item.Key && item.Key !== params.prefix)
      .map((item) => ({
        key: item.Key ?? "",
        name: lastSegment(item.Key ?? ""),
        size: item.Size ?? 0,
        lastModified: item.LastModified?.toISOString() ?? null,
        etag: item.ETag?.replaceAll('"', "") ?? null,
        storageClass: item.StorageClass ?? null,
      })),
    nextToken: page.IsTruncated ? (page.NextContinuationToken ?? null) : null,
  };
}

export async function uploadObjects(bucket: string, prefix: string, files: File[]): Promise<TUploadResult> {
  const { s3, config } = await getClients();

  const tooLarge = files.find((f) => f.size > config.maxUploadBytes);
  if (tooLarge) {
    throw new ApiError(413, "FILE_TOO_LARGE", `${tooLarge.name} is over the ${config.maxUploadBytes / 1024 / 1024} MiB limit`, {
      file: tooLarge.name,
      maxUploadBytes: config.maxUploadBytes,
    });
  }

  const { objectCount } = await countBucket(bucket);
  if (objectCount + files.length > EMULATOR_MAX_OBJECTS_PER_BUCKET) {
    throw new ApiError(409, "BUCKET_OBJECT_LIMIT", "These files would take the bucket past the emulator's 1,000-object limit", {
      objectCount,
      incoming: files.length,
      maxObjectsPerBucket: EMULATOR_MAX_OBJECTS_PER_BUCKET,
    });
  }

  const uploaded: TUploadResult["uploaded"] = [];
  for (const file of files) {
    const key = prefix + file.name;
    const body = Readable.fromWeb(file.stream() as Parameters<typeof Readable.fromWeb>[0]);
    const upload = new Upload({
      client: s3,
      partSize: PART_SIZE,
      queueSize: 2,
      params: {
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: file.type || "application/octet-stream",
        ContentLength: file.size,
      },
    });
    await upload.done();
    uploaded.push({ key, size: file.size });
  }
  return { uploaded };
}

export async function createFolder(bucket: string, key: string): Promise<void> {
  const { s3 } = await getClients();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: new Uint8Array(0), ContentLength: 0 }));
}

async function keysUnderPrefix(bucket: string, prefix: string): Promise<string[]> {
  const { s3 } = await getClients();
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, MaxKeys: 1000, ContinuationToken: token }),
    );
    for (const item of page.Contents ?? []) if (item.Key) keys.push(item.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

export async function deleteObjects(bucket: string, keys: string[], prefixes: string[]): Promise<TDeleteObjectsResult> {
  const { s3 } = await getClients();
  const expanded = await Promise.all(prefixes.map((p) => keysUnderPrefix(bucket, p)));
  const all = [...new Set([...keys, ...expanded.flat()])];

  let deleted = 0;
  const errors: TDeleteObjectsResult["errors"] = [];
  for (let i = 0; i < all.length; i += 1000) {
    const batch = all.slice(i, i + 1000);
    const result = await s3.send(
      new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }),
    );
    const failed = result.Errors ?? [];
    deleted += batch.length - failed.length;
    errors.push(...failed.map((e) => ({ key: e.Key ?? "", message: e.Message ?? e.Code ?? "Failed" })));
  }
  return { deleted, errors };
}

export async function getObjectDetails(bucket: string, key: string): Promise<TObjectDetails> {
  const { s3 } = await getClients();
  const [head, tagging] = await Promise.all([
    s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key })),
    s3.send(new GetObjectTaggingCommand({ Bucket: bucket, Key: key })).catch(() => undefined),
  ]);
  return {
    bucket,
    key,
    size: head.ContentLength ?? 0,
    contentType: head.ContentType ?? null,
    etag: head.ETag?.replaceAll('"', "") ?? null,
    lastModified: head.LastModified?.toISOString() ?? null,
    storageClass: head.StorageClass ?? "STANDARD",
    versionId: head.VersionId && head.VersionId !== "null" ? head.VersionId : null,
    serverSideEncryption: head.ServerSideEncryption ?? null,
    metadata: head.Metadata ?? {},
    tags: (tagging?.TagSet ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
  };
}

/** Streams an object through the console. Presigned URLs are unreliable in the emulator. */
export async function getObjectStream(bucket: string, key: string, inline: boolean): Promise<Response> {
  const { s3 } = await getClients();
  const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!object.Body) throw new ApiError(404, "OBJECT_NOT_FOUND", "The object has no body");

  const filename = encodeURIComponent(lastSegment(key) || "download");
  const headers = new Headers({
    "Content-Type": object.ContentType ?? "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${filename}`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (object.ContentLength !== undefined) headers.set("Content-Length", String(object.ContentLength));
  if (object.ETag) headers.set("ETag", object.ETag);
  return new Response(object.Body.transformToWebStream(), { status: 200, headers });
}

const TEXT_TYPES = /^(text\/|application\/(json|xml|javascript|x-yaml|yaml|toml|x-sh|sql|csv)|.*\+(json|xml)$)/;
const TEXT_EXTENSIONS = /\.(txt|md|csv|tsv|log|json|ya?ml|toml|xml|html?|css|js|mjs|ts|tsx|jsx|sh|sql|env|ini|conf)$/i;
const IMAGE_TYPES = /^image\/(png|jpe?g|gif|webp|avif|svg\+xml)$/;

export async function getObjectPreview(bucket: string, key: string): Promise<TObjectPreview> {
  const { s3 } = await getClients();
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  const contentType = head.ContentType ?? null;
  const type = contentType ?? "";

  if (IMAGE_TYPES.test(type)) {
    return (head.ContentLength ?? 0) <= 10 * PREVIEW_BYTES ? { kind: "image", contentType } : { kind: "none", contentType };
  }
  if (!TEXT_TYPES.test(type) && !TEXT_EXTENSIONS.test(key)) return { kind: "none", contentType };

  const size = head.ContentLength ?? 0;
  if (size === 0) return { kind: "text", text: "", truncated: false, contentType };
  const object = await s3.send(
    new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${PREVIEW_BYTES - 1}` }),
  );
  const raw = (await object.Body?.transformToString("utf-8")) ?? "";
  const truncated = size > PREVIEW_BYTES;

  const looksJson = /json/.test(type) || /\.json$/i.test(key);
  if (looksJson && !truncated) {
    try {
      return { kind: "json", text: JSON.stringify(JSON.parse(raw), null, 2), truncated, contentType };
    } catch {
      // Not valid JSON: show it as text.
    }
  }
  return { kind: "text", text: raw, truncated, contentType };
}
