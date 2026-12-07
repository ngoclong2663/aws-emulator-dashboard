import type { TAccess, TInputKind } from "../types";

export type TTargetInfo = { kind: string; name: string; href: string | null; /** What AWS and the emulator ask for before they deliver. */ needs: string };

export const ruleHref = (bus: string, name: string) => `/eventbridge/rules/view?bus=${encodeURIComponent(bus)}&name=${encodeURIComponent(name)}`;
export const scheduleHref = (group: string, name: string) => `/eventbridge/schedules/view?group=${encodeURIComponent(group)}&name=${encodeURIComponent(name)}`;
export const sendHref = (bus: string) => `/eventbridge/send?bus=${encodeURIComponent(bus)}`;

const ROLE = "A role that EventBridge may assume and that may call it.";

/** What an ARN names. A queue and a bus have a page here. */
export function targetInfo(arn: string): TTargetInfo {
  const [, , service = "", , , ...rest] = arn.split(":");
  const resource = rest.join(":");
  const after = (prefix: string) => resource.slice(prefix.length);
  if (service === "sqs") return { kind: "SQS queue", name: resource, href: `/sqs/${encodeURIComponent(resource)}`, needs: "A queue policy that lets events.amazonaws.com send messages." };
  if (service === "lambda" && resource.startsWith("function:"))
    return {
      kind: "Lambda function",
      name: after("function:"),
      href: `/lambda/functions/view?name=${encodeURIComponent(after("function:"))}`,
      needs: "A permission for events.amazonaws.com on the function (add-permission, or aws_lambda_permission).",
    };
  if (service === "sns") return { kind: "SNS topic", name: resource, href: `/sns/topic?arn=${encodeURIComponent(arn)}`, needs: "A topic policy that lets events.amazonaws.com publish." };
  if (service === "logs" && resource.startsWith("log-group:"))
    return { kind: "Log group", name: after("log-group:").replace(/:\*$/, ""), href: null, needs: "A CloudWatch Logs resource policy for events.amazonaws.com and delivery.logs.amazonaws.com." };
  if (service === "states") return { kind: "State machine", name: after("stateMachine:"), href: null, needs: ROLE };
  if (service === "events" && resource.startsWith("event-bus/"))
    return { kind: "Event bus", name: after("event-bus/"), href: `/eventbridge/rules?bus=${encodeURIComponent(after("event-bus/"))}`, needs: "For a bus of another account or Region, a role and a policy on that bus." };
  if (service === "events" && resource.startsWith("api-destination/")) return { kind: "API destination", name: resource.split("/")[1] ?? resource, href: null, needs: ROLE };
  if (service === "events" && resource.startsWith("archive/")) return { kind: "Archive", name: after("archive/"), href: "/eventbridge/archives", needs: "Nothing: AWS manages it." };
  return { kind: service || "Target", name: resource || arn, href: null, needs: ROLE };
}

export const INPUT_TEXT: Record<TInputKind, string> = { event: "The event", path: "A part of the event", constant: "A constant", transformer: "A text made from the event" };

export const isFunctionArn = (arn: string) => arn.split(":")[2] === "lambda";

/** Whether the rule may send to it, in the words of a queue or of a function. */
export function accessOf(access: Exclude<TAccess, null>, arn: string): { type: "success" | "error" | "info"; text: string } {
  const fn = isFunctionArn(arn);
  return {
    allowed: { type: "success" as const, text: fn ? "May call it" : "May send" },
    refused: { type: "error" as const, text: fn ? "Refused by the function's policy" : "Refused by the queue's policy" },
    missing: { type: "error" as const, text: fn ? "The function doesn't exist" : "The queue doesn't exist" },
    unknown: { type: "info" as const, text: "Can't tell from the policy" },
  }[access];
}

/** The statement that lets one rule send to one queue, and nothing else. */
export const queueStatement = (queueArn: string, ruleArn: string) =>
  JSON.stringify(
    { Effect: "Allow", Principal: { Service: "events.amazonaws.com" }, Action: "sqs:SendMessage", Resource: queueArn, Condition: { ArnEquals: { "aws:SourceArn": ruleArn } } },
    null,
    2,
  );

/** Indented, unless that could change a number that JavaScript can't hold. */
export function prettyJson(text: string): string {
  if (/\d{16}/.test(text)) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** "rate(5 minutes)" → "Every 5 minutes". Others are shown as they are. */
export function scheduleText(expression: string): string {
  const rate = /^rate\((\d+) (\w+)\)$/.exec(expression);
  if (!rate) return expression;
  return rate[1] === "1" ? `Every ${rate[2]}` : `Every ${rate[1]} ${rate[2]}`;
}
