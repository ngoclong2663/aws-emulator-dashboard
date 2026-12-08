import type { z } from "zod";

/** The first message for each field, keyed by its path ("routeSettings.0.rate"). */
export function issuesOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

/** A number field's text as a number, or NaN so the schema says "Enter a number". */
export const numberOf = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
