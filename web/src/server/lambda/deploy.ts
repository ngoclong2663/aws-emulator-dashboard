import "server-only";

import { GetRoleCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, DeleteFunctionCommand, InvokeCommand, UpdateFunctionCodeCommand, type FunctionCode } from "@aws-sdk/client-lambda";
import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";

import { MAX_ZIP_BYTES, newFunctionOf, RUNTIMES, type TNewFunction } from "@/features/lambda/schemas/lambda-schemas";
import type { TFunctionSummary, TInvokeResult } from "@/features/lambda/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { configOf, toSummary } from "./functions";
import { handlerFiles, NotZip, runnable, trustsLambda, ZIP_TAIL_BYTES, zipNames } from "./rules";
import { fieldError, formError, lambdaCall } from "./shared";

type TCode = { zip: Uint8Array } | { bucket: string; key: string };

const tooLarge = () => new ApiError(413, "ZIP_TOO_LARGE", "A zip sent from here is at most 12 MB. Upload it to S3 and deploy it from there");
const notZip = () => new ApiError(400, "INVALID_ZIP", "This file isn't a zip");

/** The text fields, and the zip with its size checked first, as the Rust API checks it while it streams. */
async function readForm(request: Request): Promise<{ fields: Record<string, string>; zip: Uint8Array | null }> {
  const form = await request.formData().catch(() => {
    throw new ApiError(400, "INVALID_FORM", "Send the form as multipart/form-data");
  });
  const file = form.get("file");
  if (file instanceof File && file.size > MAX_ZIP_BYTES) throw tooLarge();
  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (key !== "file" && typeof value === "string") fields[key] = value;
  const zip = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : typeof file === "string" ? new TextEncoder().encode(file) : null;
  return { fields, zip };
}

/** A zip sent here, or one in S3: exactly one of them. */
function codeOf(fields: Record<string, string>, zip: Uint8Array | null): TCode {
  const bucket = (fields.s3Bucket ?? "").trim();
  const key = (fields.s3Key ?? "").trim();
  const inS3 = Boolean(bucket || key);
  if (zip && inS3) throw formError("Choose a zip or a zip in S3, not both");
  if (zip) return { zip };
  if (inS3 && (!bucket || !key)) throw formError("Enter the bucket and the key of the zip");
  if (inS3) return { bucket, key };
  throw formError("Choose a zip, or a zip in S3");
}

/** The object's size, or null when there is no such object. */
async function objectSize(bucket: string, key: string): Promise<number | null> {
  const { s3 } = await getClients();
  try {
    return (await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))).ContentLength ?? 0;
  } catch (err) {
    const e = (err ?? {}) as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (e.name === "NotFound" || e.name === "NoSuchKey" || e.name === "NoSuchBucket" || e.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

async function objectTail(bucket: string, key: string, bytes: number): Promise<Uint8Array> {
  const { s3 } = await getClients();
  const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=-${bytes}` }));
  return (await out.Body?.transformToByteArray()) ?? new Uint8Array();
}

/** The zip is a zip, not too large, and holds the handler's file. A zip in S3 is checked from its end; when its names aren't there, the handler isn't checked. */
async function checkCode(code: TCode, runtime: string, handler: string): Promise<void> {
  let names: string[] | null;
  try {
    if ("zip" in code) {
      if (code.zip.length > MAX_ZIP_BYTES) throw tooLarge();
      names = zipNames(code.zip, 0);
    } else {
      const size = await objectSize(code.bucket, code.key);
      if (size === null) throw new ApiError(404, "ZIP_NOT_FOUND", `s3://${code.bucket}/${code.key} does not exist`);
      const read = Math.min(size, ZIP_TAIL_BYTES);
      names = zipNames(await objectTail(code.bucket, code.key, read), size - read);
    }
  } catch (err) {
    if (err instanceof NotZip) throw notZip();
    throw err;
  }
  if (!runnable(runtime)) return;
  const files = handlerFiles(runtime, handler);
  if (!files) throw new ApiError(400, "HANDLER_NOT_IN_ZIP", "A handler is a file and a function: file.function");
  if (names && !files.some((f) => names.includes(f))) {
    throw new ApiError(400, "HANDLER_NOT_IN_ZIP", `The zip has no ${files.join(" or ")}, so ${handler} can't be found`);
  }
}

const functionCode = (code: TCode): FunctionCode => ("zip" in code ? { ZipFile: code.zip } : { S3Bucket: code.bucket, S3Key: code.key });

/** The role's trust policy, or null when there is no such role. */
async function roleTrust(roleName: string): Promise<string | null> {
  const { iam } = await getClients();
  try {
    return (await iam.send(new GetRoleCommand({ RoleName: roleName }))).Role?.AssumeRolePolicyDocument ?? "";
  } catch (err) {
    // The JavaScript SDK calls it NoSuchEntityException.
    const name = (err as { name?: string } | null)?.name;
    if (name === "NoSuchEntity" || name === "NoSuchEntityException") return null;
    throw err;
  }
}

/** Checks what the emulator accepts and AWS refuses: a role that doesn't exist, environment names, and a zip without its handler. */
async function create(f: TNewFunction, code: TCode): Promise<TFunctionSummary> {
  if (!(RUNTIMES as readonly string[]).includes(f.runtime)) throw new ApiError(400, "RUNTIME_NOT_SUPPORTED", "The emulator runs only Node.js and Python functions");
  const roleName = f.role.split("/").pop() ?? "";
  const trust = await roleTrust(roleName);
  if (trust === null) throw new ApiError(400, "ROLE_NOT_USABLE", `The role ${roleName} doesn't exist`);
  if (!trustsLambda(trust)) {
    throw new ApiError(400, "ROLE_NOT_USABLE", `The role ${roleName} doesn't let Lambda use it: its trust policy must allow lambda.amazonaws.com`);
  }
  await checkCode(code, f.runtime, f.handler);
  const { lambda } = await getClients();
  const out = await lambdaCall(() =>
    lambda.send(
      new CreateFunctionCommand({
        FunctionName: f.name,
        Runtime: f.runtime as (typeof RUNTIMES)[number],
        Handler: f.handler,
        Role: f.role,
        MemorySize: f.memoryMb,
        Timeout: f.timeoutSeconds,
        Description: f.description,
        Environment: Object.keys(f.environment).length ? { Variables: f.environment } : undefined,
        Code: functionCode(code),
      }),
    ),
  );
  return toSummary(out);
}

/** `multipart/form-data`: the settings, then `file`, or `s3Bucket` and `s3Key`. */
export async function createFunction(request: Request): Promise<TFunctionSummary> {
  const { fields, zip } = await readForm(request);
  const checked = newFunctionOf(fields);
  if ("problem" in checked) throw fieldError(checked.problem.field, checked.problem.message);
  return create(checked.function, codeOf(fields, zip));
}

export async function updateCode(name: string, request: Request): Promise<TFunctionSummary> {
  const { fields, zip } = await readForm(request);
  const code = codeOf(fields, zip);
  const current = await configOf(name);
  await checkCode(code, current.Runtime ?? "", current.Handler ?? "");
  const { lambda } = await getClients();
  const out = await lambdaCall(() =>
    lambda.send(new UpdateFunctionCodeCommand({ FunctionName: name, ...("zip" in code ? { ZipFile: code.zip } : { S3Bucket: code.bucket, S3Key: code.key }) })),
  );
  return toSummary(out);
}

export async function invokeFunction(name: string, event: unknown): Promise<TInvokeResult> {
  const { lambda } = await getClients();
  const out = await lambdaCall(() =>
    lambda.send(new InvokeCommand({ FunctionName: name, Payload: new TextEncoder().encode(JSON.stringify(event)), LogType: "Tail" })),
  );
  return {
    statusCode: out.StatusCode ?? 0,
    functionError: out.FunctionError || null,
    payload: out.Payload ? new TextDecoder().decode(out.Payload) : "",
    log: out.LogResult ? Buffer.from(out.LogResult, "base64").toString("utf8") : null,
  };
}

export async function deleteFunction(name: string): Promise<void> {
  const { lambda } = await getClients();
  await lambdaCall(() => lambda.send(new DeleteFunctionCommand({ FunctionName: name })));
}
