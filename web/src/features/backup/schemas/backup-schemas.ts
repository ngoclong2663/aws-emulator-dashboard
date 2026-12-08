import { z } from "zod";

export const vaultName = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{2,50}$/, "2 to 50 letters, numbers, dashes and underscores");

const arn = (what: string) =>
  z
    .string()
    .trim()
    .regex(/^arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:\d{12}:\S+$/, `Enter ${what} ARN`);

const roleArn = z
  .string()
  .trim()
  .regex(/^arn:aws[a-z-]*:iam::\d{12}:role\/\S+$/, "Pick a role");

const days = z.number("Enter a number").int("A whole number").min(0, "0 or more").max(36500, "At most 36,500 days");

export const vaultSchema = z.object({ name: vaultName });
export const vaultQuerySchema = z.object({ name: vaultName });

export const lockSchema = z
  .object({
    name: vaultName,
    /** Remove a governance-mode lock instead of setting one. */
    remove: z.boolean().default(false),
    minDays: days.min(1, "At least 1 day").default(1),
    /** 0 for no maximum. */
    maxDays: days.default(0),
    /** Days until the lock can't be changed (compliance mode, at least 3); 0 keeps it in governance mode. */
    changeableDays: days.refine((v) => v === 0 || v >= 3, "At least 3 days, or 0 for governance mode").default(0),
  })
  .refine((b) => b.maxDays === 0 || b.maxDays >= b.minDays, { path: ["maxDays"], message: "At least the minimum, or 0 for none" });

export const recoveryPointQuerySchema = z.object({ vault: vaultName, arn: arn("a recovery point") });

export const planSchema = z
  .object({
    /** Set to update the plan with this ID. */
    id: z.string().trim().max(128).default(""),
    name: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_.-]{1,50}$/, "1 to 50 letters, numbers, periods, dashes and underscores"),
    ruleName: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_.-]{1,50}$/, "1 to 50 letters, numbers, periods, dashes and underscores")
      .default("daily"),
    vault: vaultName,
    /** cron(...) in UTC, or empty for on demand only. */
    schedule: z
      .string()
      .trim()
      .refine((v) => v === "" || /^cron\(\S+( \S+){5}\)$/.test(v), "A cron expression such as cron(0 5 * * ? *), or empty")
      .default("cron(0 5 * * ? *)"),
    startWindowMinutes: z.number("Enter a number").int("A whole number").min(60, "At least 60 minutes").max(43200, "At most 43,200 minutes").default(60),
    completionWindowMinutes: z.number("Enter a number").int("A whole number").min(120, "At least 120 minutes").max(5256000).default(10080),
    /** 0 for never. */
    coldAfterDays: days.default(0),
    deleteAfterDays: days.default(0),
  })
  .refine((b) => !(b.coldAfterDays && b.deleteAfterDays) || b.deleteAfterDays >= b.coldAfterDays + 90, {
    path: ["deleteAfterDays"],
    message: "At least 90 days after the move to cold storage",
  });
export const planQuerySchema = z.object({ id: z.string().trim().min(1, "A plan ID").max(128) });

export const selectionSchema = z
  .object({
    planId: z.string().trim().min(1, "A plan ID").max(128),
    name: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_.-]{1,50}$/, "1 to 50 letters, numbers, periods, dashes and underscores"),
    roleArn,
    tagKey: z.string().trim().max(128, "At most 128 characters").default(""),
    tagValue: z.string().trim().max(256, "At most 256 characters").default(""),
    resources: z.array(arn("a resource")).max(50, "At most 50 resources").default([]),
  })
  .refine((b) => b.tagKey !== "" || b.resources.length > 0, { path: ["tagKey"], message: "Enter a tag, or pick resources" });
export const selectionQuerySchema = z.object({ planId: z.string().trim().min(1).max(128), id: z.string().trim().min(1).max(128) });

export const jobKind = z.enum(["backup", "restore", "copy"]);
export const jobsQuerySchema = z.object({ kind: jobKind.default("backup") });
export const jobQuerySchema = z.object({ kind: jobKind.default("backup"), id: z.string().trim().min(1, "A job ID").max(128) });

export const backupJobSchema = z.object({ vault: vaultName, resourceArn: arn("a resource"), roleArn });
export const restoreSchema = z.object({
  recoveryPointArn: arn("a recovery point"),
  roleArn,
  tableName: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]{3,255}$/, "3 to 255 letters, numbers, periods, dashes and underscores"),
});
export const copySchema = z
  .object({ recoveryPointArn: arn("a recovery point"), sourceVault: vaultName, targetVault: vaultName, roleArn })
  .refine((b) => b.sourceVault !== b.targetVault, { path: ["targetVault"], message: "Pick another vault" });

export type TLockBody = z.infer<typeof lockSchema>;
export type TPlanBody = z.infer<typeof planSchema>;
export type TSelectionBody = z.infer<typeof selectionSchema>;
export type TBackupJobBody = z.infer<typeof backupJobSchema>;
export type TRestoreBody = z.infer<typeof restoreSchema>;
export type TCopyBody = z.infer<typeof copySchema>;
