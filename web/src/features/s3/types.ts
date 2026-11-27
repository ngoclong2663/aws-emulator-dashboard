/** Shapes returned by `/api/v1/s3/...`. Mirrors the API contract in pdm/epic1_s3_explorer. */

export type TBucketSummary = {
  name: string;
  createdAt: string | null;
  objectCount: number;
  totalBytes: number;
};

export type TS3Limits = {
  maxObjectsPerBucket: number;
  maxUploadBytes: number;
  maxRequestBytes: number;
};

export type TListBucketsResponse = {
  buckets: TBucketSummary[];
  limits: TS3Limits;
};

export type TFolderEntry = {
  prefix: string;
  name: string;
};

export type TObjectEntry = {
  key: string;
  name: string;
  size: number;
  lastModified: string | null;
  etag: string | null;
  storageClass: string | null;
};

export type TListObjectsResponse = {
  bucket: string;
  prefix: string;
  folders: TFolderEntry[];
  objects: TObjectEntry[];
  nextToken: string | null;
};

export type TObjectDetails = {
  bucket: string;
  key: string;
  size: number;
  contentType: string | null;
  etag: string | null;
  lastModified: string | null;
  storageClass: string | null;
  versionId: string | null;
  serverSideEncryption: string | null;
  metadata: Record<string, string>;
  tags: { key: string; value: string }[];
};

export type TObjectPreview =
  | { kind: "text"; text: string; truncated: boolean; contentType: string | null }
  | { kind: "json"; text: string; truncated: boolean; contentType: string | null }
  | { kind: "image"; contentType: string | null }
  | { kind: "none"; contentType: string | null };

export type TUploadResult = {
  uploaded: { key: string; size: number }[];
};

export type TDeleteObjectsResult = {
  deleted: number;
  errors: { key: string; message: string }[];
};
