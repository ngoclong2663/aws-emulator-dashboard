import { z } from "zod";

const distributionId = z.string().regex(/^E[A-Z0-9]{1,20}$/, "Not a distribution ID");
/** A path as a viewer sends it: starts with /, no spaces. */
const path = z
  .string()
  .trim()
  .min(1, "Enter a path")
  .max(2048, "At most 2,048 characters")
  .regex(/^\/\S*$/, "Starts with /, without spaces, such as /index.html");

export const distributionQuerySchema = z.object({ id: distributionId });

export const requestSchema = z.object({ id: distributionId, path });
export type TRequestBody = z.output<typeof requestSchema>;

export const invalidationSchema = z.object({
  id: distributionId,
  paths: z
    .array(
      z
        .string()
        .trim()
        .max(1024, "At most 1,024 characters")
        .regex(/^\/\S*$/, "Starts with /, such as /index.html or /images/*"),
    )
    .min(1, "Enter a path")
    .max(15, "At most 15 paths")
    .refine((all) => new Set(all).size === all.length, "Each path once"),
});
export type TInvalidationBody = z.output<typeof invalidationSchema>;

export const functionTestSchema = z.object({
  name: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Not a function name"),
  event: z.enum(["viewer-request", "viewer-response"]).default("viewer-request"),
  method: z.enum(["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"]).default("GET"),
  uri: path,
});
export type TFunctionTestBody = z.output<typeof functionTestSchema>;

export const geoSchema = z
  .object({
    type: z.enum(["none", "whitelist", "blacklist"]),
    countries: z
      .array(z.string().regex(/^[A-Z]{2}$/, "Two capital letters, such as DE"))
      .max(250, "At most 250 countries")
      .refine((all) => new Set(all).size === all.length, "Each country once")
      .default([]),
  })
  .refine((g) => g.type === "none" || g.countries.length > 0, { message: "Choose at least one country", path: ["countries"] })
  .refine((g) => g.type !== "none" || g.countries.length === 0, { message: "No countries without a restriction", path: ["countries"] });

/** Only what is sent changes. */
export const distributionUpdateSchema = z
  .object({ id: distributionId, enabled: z.boolean().optional(), geo: geoSchema.optional() })
  .refine((u) => u.enabled !== undefined || u.geo !== undefined, { message: "Nothing to change" });
export type TDistributionUpdate = z.output<typeof distributionUpdateSchema>;

/** The request panel's field; the distribution is added when it is sent. */
export const requestFormSchema = requestSchema.pick({ path: true });
export type TRequestForm = z.input<typeof requestFormSchema>;

/** Paths as typed, one a line. */
export const invalidationFormSchema = z
  .object({ paths: z.string() })
  .transform((f) => ({ paths: f.paths.split("\n").map((p) => p.trim()).filter(Boolean) }))
  .pipe(z.object({ paths: invalidationSchema.shape.paths }));
export type TInvalidationForm = z.input<typeof invalidationFormSchema>;

export const functionTestFormSchema = functionTestSchema.pick({ name: true, event: true, method: true, uri: true });
export type TFunctionTestForm = z.input<typeof functionTestFormSchema>;

/** Countries as typed: "DE, FR" or "DE FR". */
export const editFormSchema = z
  .object({ enabled: z.boolean(), geoType: z.enum(["none", "whitelist", "blacklist"]), countries: z.string() })
  .transform((f): { enabled: boolean; geo: z.input<typeof geoSchema> } => ({
    enabled: f.enabled,
    geo: { type: f.geoType, countries: f.geoType === "none" ? [] : f.countries.toUpperCase().split(/[\s,]+/).filter(Boolean) },
  }))
  .pipe(z.object({ enabled: z.boolean(), geo: geoSchema }));
export type TEditForm = z.input<typeof editFormSchema>;
