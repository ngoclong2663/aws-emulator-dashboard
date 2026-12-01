import type { z } from "zod";

import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";

export type TErrors<TField extends string> = Partial<Record<TField | "root", string>>;

/** The first problem of each field. What belongs to none of them goes to the form. */
export function problemsOf<TField extends string>(error: z.ZodError, fields: readonly TField[]): TErrors<TField> {
  const found: TErrors<TField> = {};
  for (const issue of error.issues) found[fields.find((f) => f === issue.path[0]) ?? "root"] ??= issue.message;
  return found;
}

/** Where an API error belongs: the field it names, or the one its code is about. */
export function problemOf<TField extends string>(err: unknown, fields: readonly TField[], codes: Partial<Record<string, TField>>, fallback: string): TErrors<TField> {
  const named = errorField(err);
  const field = fields.find((f) => f === named) ?? (err instanceof ApiClientError ? codes[err.code] : undefined) ?? "root";
  return { [field]: errorMessage(err, fallback) } as TErrors<TField>;
}

/** Empty or not a whole number: something the schema refuses. */
export const toNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : -1);
