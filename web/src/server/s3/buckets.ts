import "server-only";

import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectsCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  type ObjectIdentifier,
} from "@aws-sdk/client-s3";

import type { TBucketSummary, TListBucketsResponse } from "@/features/s3/types";
import { getClients } from "@/server/emulator/clients";
import { EMULATOR_MAX_OBJECTS_PER_BUCKET, EMULATOR_MAX_REQUEST_BYTES } from "@/server/emulator/config";

/** Counts objects and bytes in a bucket. Cheap locally: a bucket holds at most 1,000 objects. */
export async function countBucket(bucket: string): Promise<{ objectCount: number; totalBytes: number }> {
  const { s3 } = await getClients();
  let objectCount = 0;
  let totalBytes = 0;
  let token: string | undefined;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 1000, ContinuationToken: token }),
    );
    for (const item of page.Contents ?? []) {
      objectCount += 1;
      totalBytes += item.Size ?? 0;
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return { objectCount, totalBytes };
}

export async function listBuckets(): Promise<TListBucketsResponse> {
  const { s3, config } = await getClients();
  const result = await s3.send(new ListBucketsCommand({}));
  const buckets: TBucketSummary[] = await Promise.all(
    (result.Buckets ?? []).map(async (bucket) => {
      const name = bucket.Name ?? "";
      const counts = await countBucket(name).catch(() => ({ objectCount: 0, totalBytes: 0 }));
      return { name, createdAt: bucket.CreationDate?.toISOString() ?? null, ...counts };
    }),
  );
  buckets.sort((a, b) => a.name.localeCompare(b.name));
  return {
    buckets,
    limits: {
      maxObjectsPerBucket: EMULATOR_MAX_OBJECTS_PER_BUCKET,
      maxUploadBytes: config.maxUploadBytes,
      maxRequestBytes: EMULATOR_MAX_REQUEST_BYTES,
    },
  };
}

export async function createBucket(name: string): Promise<void> {
  const { s3 } = await getClients();
  await s3.send(new CreateBucketCommand({ Bucket: name }));
}

/** Deletes every object version and delete marker, 1,000 per request. */
export async function emptyBucket(bucket: string): Promise<number> {
  const { s3 } = await getClients();
  let removed = 0;
  let keyMarker: string | undefined;
  let versionMarker: string | undefined;
  do {
    const page = await s3.send(
      new ListObjectVersionsCommand({ Bucket: bucket, KeyMarker: keyMarker, VersionIdMarker: versionMarker }),
    );
    const targets: ObjectIdentifier[] = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]
      .filter((v) => v.Key)
      .map((v) => ({ Key: v.Key, VersionId: v.VersionId }));
    for (let i = 0; i < targets.length; i += 1000) {
      const batch = targets.slice(i, i + 1000);
      await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch, Quiet: true } }));
      removed += batch.length;
    }
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
    versionMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
  } while (keyMarker);
  return removed;
}

export async function deleteBucket(bucket: string, force: boolean): Promise<void> {
  const { s3 } = await getClients();
  if (force) await emptyBucket(bucket);
  await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
}
