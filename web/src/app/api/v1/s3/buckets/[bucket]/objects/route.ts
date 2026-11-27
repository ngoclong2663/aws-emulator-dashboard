import { z } from "zod";

import { deleteObjectsSchema, listObjectsQuerySchema, prefixSchema } from "@/features/s3/schemas/s3-schemas";
import { ApiError } from "@/server/http/api-error";
import { readJson, route } from "@/server/http/handler";
import { deleteObjects, listObjects, uploadObjects } from "@/server/s3/objects";

import { bucketParamSchema } from "@/server/s3/params";

type TParams = { bucket: string };

export const GET = route<TParams>(async (request, params) => {
  const { bucket } = bucketParamSchema.parse(params);
  const query = listObjectsQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await listObjects({ bucket, ...query }));
});

export const POST = route<TParams>(async (request, params) => {
  const { bucket } = bucketParamSchema.parse(params);
  const form = await request.formData().catch(() => {
    throw new ApiError(400, "INVALID_FORM", "Send the files as multipart/form-data");
  });
  const prefix = prefixSchema.parse(form.get("prefix") ?? "");
  const files = z
    .array(z.instanceof(File))
    .min(1, "Choose at least one file")
    .max(100, "Upload at most 100 files at once")
    .parse(form.getAll("file"));
  return Response.json(await uploadObjects(bucket, prefix, files), { status: 201 });
});

export const DELETE = route<TParams>(async (request, params) => {
  const { bucket } = bucketParamSchema.parse(params);
  const { keys, prefixes } = deleteObjectsSchema.parse(await readJson(request));
  return Response.json(await deleteObjects(bucket, keys, prefixes));
});
