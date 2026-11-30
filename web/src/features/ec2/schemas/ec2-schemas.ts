import { z } from "zod";

const ref = (prefix: string, message: string) => z.string().regex(new RegExp(`^${prefix}-[0-9a-z]+$`), message);
/** The AWS limit on user data, before Base64. */
export const MAX_USER_DATA_BYTES = 16384;

export const launchSchema = z.object({
  name: z.string().trim().max(256, "At most 256 characters").default(""),
  imageId: ref("ami", "Choose an image"),
  instanceType: z.string().regex(/^[a-z0-9-]+\.[a-z0-9-]+$/, "Choose an instance type"),
  /** Empty: no key pair. */
  keyName: z.string().max(255).default(""),
  subnetId: ref("subnet", "Choose a subnet"),
  /** Empty: the VPC's default group. */
  groupIds: z.array(ref("sg", "Choose a security group")).max(16, "At most 16 security groups").default([]),
  /** "subnet" follows the subnet's own setting. */
  publicIp: z.enum(["subnet", "on", "off"]).default("subnet"),
  /** GiB; null keeps the image's size. */
  volumeSize: z.number().int("Enter a whole number").min(1, "Size: 1–16384 GiB").max(16384, "Size: 1–16384 GiB").nullable().default(null),
  userData: z
    .string()
    .refine((t) => new TextEncoder().encode(t).length <= MAX_USER_DATA_BYTES, "User data can be at most 16 KB")
    .default(""),
  count: z.number().int("Enter a whole number").min(1, "Count: 1–20").max(20, "Count: 1–20").default(1),
});
export type TLaunchValues = z.input<typeof launchSchema>;
export type TLaunchBody = z.output<typeof launchSchema>;

export const actionSchema = z.object({
  action: z.enum(["start", "stop", "reboot", "terminate"]),
  ids: z.array(ref("i", "Not an instance ID")).min(1, "Select at least one instance").max(100, "At most 100 instances at once"),
});
export const changeTypeSchema = launchSchema.pick({ instanceType: true });

export const createKeyPairSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name")
    .max(255, "At most 255 characters")
    .regex(/^[\x20-\x7e]+$/, "Use ASCII characters only"),
  type: z.enum(["rsa", "ed25519"]).default("rsa"),
});
export type TCreateKeyPairBody = z.output<typeof createKeyPairSchema>;

export const launchFromTemplateSchema = z.object({
  version: z.number().int().min(1, "Choose a version"),
  count: launchSchema.shape.count,
  /** Empty: the template's subnet, or the default VPC. */
  subnetId: z.union([z.literal(""), ref("subnet", "Choose a subnet")]).default(""),
});
export type TLaunchFromTemplateBody = z.output<typeof launchFromTemplateSchema>;

// --- Paths and query strings
export const instanceParamSchema = z.object({ id: ref("i", "Not an instance ID") });
export const templateParamSchema = z.object({ id: ref("lt", "Not a launch template ID") });
export const imagesQuerySchema = z.object({ search: z.string().max(128).default("") });
export const keyPairQuerySchema = z.object({ name: z.string({ error: "name is required" }).min(1, "name is required").max(255) });
