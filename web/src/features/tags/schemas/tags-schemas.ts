import { z } from "zod";

/** AWS's limits: a key of 1 to 128 characters, a value of up to 256. No value: any value of the key. */
export const taggedQuerySchema = z.object({
  key: z.string().default("").pipe(z.string().min(1, "Choose a tag key").max(128, "A tag key is at most 128 characters")),
  value: z.string().max(256, "A tag value is at most 256 characters").optional(),
});
