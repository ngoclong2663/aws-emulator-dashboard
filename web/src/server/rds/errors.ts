import "server-only";

import { ApiError } from "@/server/http/api-error";

export const fieldError = (field: string, message: string) => new ApiError(400, "VALIDATION_FAILED", message, { fields: { [field]: [message] } });
export const invalidState = (message: string) => new ApiError(409, "INVALID_DATABASE_STATE", message);

/** The emulator names the parameter only in the message. */
const FIELDS: [RegExp, string][] = [
  [/db instance class/i, "instanceClass"],
  [/cannot find version/i, "engineVersion"],
  [/storage size/i, "storage"],
  [/master ?user ?name/i, "username"],
];

/** Turns what AWS refuses into an error on a form field, where it is about one. */
export function explain(err: unknown): unknown {
  const { name = "", message = "" } = err as { name?: string; message?: string };
  if (err instanceof ApiError || !["InvalidParameterValue", "InvalidParameterCombination", "InvalidParameterValueException", "InvalidParameterCombinationException"].includes(name)) return err;
  const field = FIELDS.find(([pattern]) => pattern.test(message))?.[1];
  return field ? fieldError(field, message) : new ApiError(400, "AWS_VALIDATION_ERROR", message);
}

export async function explained<TResult>(call: Promise<TResult>): Promise<TResult> {
  try {
    return await call;
  } catch (err) {
    throw explain(err);
  }
}
