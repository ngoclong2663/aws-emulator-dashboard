import { z } from "zod";

export const MACHINE_TYPES = ["STANDARD", "EXPRESS"] as const;
export const LOG_LEVELS = ["OFF", "ALL", "ERROR", "FATAL"] as const;

const MAX_PAYLOAD = 262_144;

const machineArn = z
  .string()
  .trim()
  .regex(/^arn:aws:states:[a-z0-9-]+:\d{12}:stateMachine:[A-Za-z0-9_-]{1,80}(:[A-Za-z0-9_-]{1,80})?$/, "A state machine ARN");
const executionArn = z
  .string()
  .trim()
  .regex(/^arn:aws:states:[a-z0-9-]+:\d{12}:execution:[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_-]{1,80}$/, "An execution ARN");
const roleArn = z
  .string()
  .trim()
  .regex(/^arn:aws:iam::\d{12}:role\/[\w+=,.@/-]{1,512}$/, "Pick a role");

/** Text that must parse as JSON, as Step Functions requires for inputs and outputs. */
const jsonText = (what: string, max = MAX_PAYLOAD) =>
  z
    .string()
    .max(max, `At most ${max.toLocaleString("en-US")} characters`)
    .refine((v) => {
      try {
        JSON.parse(v);
        return true;
      } catch {
        return false;
      }
    }, `The ${what} must be JSON`);

/** A whole definition: a JSON object with StartAt and States. */
const definitionText = z
  .string()
  .min(1, "Enter the definition")
  .max(1_048_576, "At most 1 MB")
  .superRefine((v, ctx) => {
    let d: unknown;
    try {
      d = JSON.parse(v);
    } catch (e) {
      ctx.addIssue({ code: "custom", message: `The definition isn't JSON: ${(e as Error).message}` });
      return;
    }
    if (!d || typeof d !== "object" || Array.isArray(d)) ctx.addIssue({ code: "custom", message: "The definition must be a JSON object" });
    else if (typeof (d as { StartAt?: unknown }).StartAt !== "string" || typeof (d as { States?: unknown }).States !== "object")
      ctx.addIssue({ code: "custom", message: "The definition needs StartAt and States" });
  });

export const machineQuerySchema = z.object({ arn: machineArn });
export const executionQuerySchema = z.object({ arn: executionArn });

export const startSchema = z.object({
  arn: machineArn,
  input: jsonText("input").default("{}"),
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,80}$/, "Letters, digits, - and _, at most 80")
    .optional(),
});

export const stopSchema = z.object({
  arn: executionArn,
  error: z.string().trim().max(256, "At most 256 characters").default(""),
  cause: z.string().trim().max(32_768, "At most 32,768 characters").default(""),
});

export const redriveSchema = z.object({ arn: executionArn });

export const tokenSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("success"), token: z.string().trim().min(1, "No token").max(1_024, "At most 1,024 characters"), output: jsonText("output").default("{}") }),
  z.object({
    outcome: z.literal("failure"),
    token: z.string().trim().min(1, "No token").max(1_024, "At most 1,024 characters"),
    error: z.string().trim().max(256, "At most 256 characters").default(""),
    cause: z.string().trim().max(32_768, "At most 32,768 characters").default(""),
  }),
]);

export const testStateSchema = z.object({
  state: z
    .string()
    .min(1, "Enter a state")
    .max(MAX_PAYLOAD, "At most 262,144 characters")
    .superRefine((v, ctx) => {
      let d: unknown;
      try {
        d = JSON.parse(v);
      } catch (e) {
        ctx.addIssue({ code: "custom", message: `The state isn't JSON: ${(e as Error).message}` });
        return;
      }
      if (!d || typeof d !== "object" || typeof (d as { Type?: unknown }).Type !== "string") ctx.addIssue({ code: "custom", message: "The state needs a Type" });
    }),
  input: jsonText("input").default("{}"),
  roleArn,
});

export const machineSchema = z
  .object({
    arn: machineArn.optional(),
    name: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,80}$/, "Letters, digits, - and _, at most 80"),
    type: z.enum(MACHINE_TYPES),
    definition: definitionText,
    roleArn,
    logLevel: z.enum(LOG_LEVELS),
    includeExecutionData: z.boolean(),
    logGroup: z
      .string()
      .trim()
      .regex(/^[\w#/.-]{1,512}$/, "Pick a log group")
      .nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.logLevel !== "OFF" && !v.logGroup) ctx.addIssue({ code: "custom", path: ["logGroup"], message: "Pick a log group for the logs" });
  });

export type TStartBody = z.infer<typeof startSchema>;
export type TStopBody = z.infer<typeof stopSchema>;
export type TRedriveBody = z.infer<typeof redriveSchema>;
export type TTokenBody = z.infer<typeof tokenSchema>;
export type TTestStateBody = z.infer<typeof testStateSchema>;
export type TMachineBody = z.infer<typeof machineSchema>;
