import { z } from "zod";

const busName = z.string().regex(/^[/.\-_A-Za-z0-9]{1,256}$/, "Not an event bus name");
const ruleName = z.string().regex(/^[.\-_A-Za-z0-9]{1,64}$/, "Not a rule name");
const scheduleName = z.string().regex(/^[.\-_A-Za-z0-9]{1,64}$/, "Not a schedule name");
const groupName = z.string().regex(/^[.\-_A-Za-z0-9]{1,64}$/, "Not a schedule group name");

export const rulesQuerySchema = z.object({ bus: busName.optional() });
export const ruleQuerySchema = z.object({ bus: busName, name: ruleName });
export const ruleInputQuerySchema = z.object({ bus: busName, name: ruleName, target: z.string().min(1, "Not a target ID").max(64, "Not a target ID") });
export const schedulesQuerySchema = z.object({ group: groupName.optional() });
export const scheduleQuerySchema = z.object({ group: groupName, name: scheduleName });

const isJsonObject = (text: string) => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
};

/** What AWS refuses, or accepts and loses, is refused here with the field at fault. */
export const eventSchema = z.object({
  bus: busName,
  source: z
    .string()
    .min(1, "Enter a source")
    .max(256, "At most 256 characters")
    .refine((s) => !s.startsWith("aws."), "Only AWS services may send events whose source starts with aws."),
  detailType: z.string().min(1, "Enter a detail type").max(128, "At most 128 characters"),
  detail: z.string().refine(isJsonObject, "Enter a JSON object, such as {}"),
});
export type TEventBody = z.output<typeof eventSchema>;
