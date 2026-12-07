import type { TAccess } from "@/features/events/types";

import type { TKeyAccess, TSubscription } from "../types";

export type TStatus = "success" | "error" | "warning" | "info" | "pending" | "stopped";

export const topicHref = (arn: string) => `/sns/topic?arn=${encodeURIComponent(arn)}`;
export const publishHref = (arn: string) => `/sns/publish?arn=${encodeURIComponent(arn)}`;
export const keyHref = (idOrArn: string) => `/kms/key?id=${encodeURIComponent(idOrArn)}`;
export const nameOf = (arn: string) => arn.split(":").at(-1) ?? arn;

/** What a subscription's endpoint is, and its page when it has one. */
export function endpointInfo(protocol: string, endpoint: string): { kind: string; name: string; href: string | null } {
  const parts = endpoint.split(":");
  if (protocol === "sqs") return { kind: "SQS queue", name: parts[5] ?? endpoint, href: parts[5] ? `/sqs/${encodeURIComponent(parts[5])}` : null };
  if (protocol === "lambda") return { kind: "Lambda function", name: parts[6] ?? endpoint, href: parts[6] && parts.length === 7 ? `/lambda/functions/view?name=${encodeURIComponent(parts[6])}` : null };
  const kind = { email: "Email", "email-json": "Email (JSON)", http: "HTTP", https: "HTTPS", sms: "SMS", application: "Mobile app", firehose: "Firehose stream" }[protocol] ?? protocol;
  return { kind, name: endpoint, href: null };
}

const KEY_TEXT: Record<TKeyAccess, { type: TStatus; text: string }> = {
  allowed: { type: "success", text: "SNS may use the queue's key" },
  refused: { type: "error", text: "The key policy doesn't let SNS use the queue's key" },
  unknown: { type: "info", text: "Can't tell from the key's state or policy" },
  disabled: { type: "error", text: "The queue's key is disabled" },
  "pending-deletion": { type: "error", text: "The queue's key is pending deletion" },
  "aws-managed": { type: "warning", text: "Delivered here, refused on AWS: SNS can't use an AWS managed key" },
  missing: { type: "error", text: "The queue's key doesn't exist" },
};
export const keyAccessText = (access: TKeyAccess) => KEY_TEXT[access];

export function accessText(access: Exclude<TAccess, null>, protocol: string): { type: TStatus; text: string } {
  const fn = protocol === "lambda";
  return {
    allowed: { type: "success" as const, text: fn ? "May call it" : "May send" },
    refused: { type: "error" as const, text: fn ? "Refused: the function has no permission for this topic" : "Refused by the queue's policy" },
    missing: { type: "error" as const, text: fn ? "The function doesn't exist" : "The queue doesn't exist" },
    unknown: { type: "info" as const, text: "Can't tell from the policy" },
  }[access];
}

/** Whether a filter policy drops anything: an empty object matches every message. */
export function hasFilter(s: TSubscription): boolean {
  if (!s.filterPolicy) return false;
  try {
    const v: unknown = JSON.parse(s.filterPolicy);
    return !(v && typeof v === "object" && Object.keys(v).length === 0);
  } catch {
    return true;
  }
}

/** One line on whether a message can arrive, the worst reason first. */
export function deliveryText(s: TSubscription): { type: TStatus; text: string } {
  if (s.pending) return { type: "warning", text: "Pending confirmation: nothing is delivered until the endpoint confirms" };
  const c = s.check;
  if (!c) return { type: "stopped", text: s.protocol === "sqs" || s.protocol === "lambda" ? "Not checked: another account or Region" : "Not checked: the emulator delivers nothing to it" };
  if (c.access && c.access !== "allowed") return accessText(c.access, s.protocol);
  if (c.key && c.key.access !== "allowed") return keyAccessText(c.key.access);
  if (!c.access) return { type: "stopped", text: "Not checked" };
  return { type: "success", text: hasFilter(s) ? "Can deliver what matches its filter policy" : "Can deliver" };
}

/** The statement that lets one topic send to one queue, and nothing else. */
export const queueStatement = (queueArn: string, topicArn: string) =>
  JSON.stringify(
    { Effect: "Allow", Principal: { Service: "sns.amazonaws.com" }, Action: "sqs:SendMessage", Resource: queueArn, Condition: { ArnEquals: { "aws:SourceArn": topicArn } } },
    null,
    2,
  );

/** The key policy statement that lets one topic use the key of an encrypted queue. */
export const keyStatement = (topicArn: string) =>
  JSON.stringify(
    { Effect: "Allow", Principal: { Service: "sns.amazonaws.com" }, Action: ["kms:GenerateDataKey", "kms:Decrypt"], Resource: "*", Condition: { ArnEquals: { "aws:SourceArn": topicArn } } },
    null,
    2,
  );

/** The command that lets one topic call one function. In Terraform: aws_lambda_permission. */
export const permissionCommand = (functionName: string, topicArn: string) =>
  [
    "aws lambda add-permission \\",
    `  --function-name ${functionName} \\`,
    `  --statement-id ${nameOf(topicArn).replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 90)}-sns \\`,
    "  --action lambda:InvokeFunction \\",
    "  --principal sns.amazonaws.com \\",
    `  --source-arn ${topicArn}`,
  ].join("\n");
