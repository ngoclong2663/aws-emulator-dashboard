import "server-only";

import { ApiError } from "@/server/http/api-error";

export const fieldError = (field: string, message: string) => new ApiError(400, "VALIDATION_FAILED", message, { fields: { [field]: [message] } });
export const conflict = (code: string, message: string) => new ApiError(409, code, message);

/** The SDK adds "Exception" to the codes it knows; the emulator's own code doesn't have it. */
const codeOf = (err: unknown) => ((err as { name?: string }).name ?? "").replace(/Exception$/, "");
const textOf = (err: unknown) => (err as { message?: string }).message ?? "";

/** Subnets and security groups share their error codes, so the message decides. */
function networkField(code: string, message: string): string | null {
  if (code === "SubnetNotFound" || code === "InvalidSubnet") return "subnetIds";
  if (code === "InvalidSecurityGroup") return "securityGroupIds";
  if (code !== "InvalidConfigurationRequest" && code !== "ValidationError") return null;
  if (/security group/i.test(message)) return "securityGroupIds";
  return /subnet/i.test(message) ? "subnetIds" : null;
}

/** Turns what AWS says into our own codes, or an error on a form field. */
export function explain(err: unknown): unknown {
  if (err instanceof ApiError) return err;
  const code = codeOf(err);
  const message = textOf(err);
  const field = networkField(code, message);
  if (field) return fieldError(field, code === "SubnetNotFound" ? "The subnet does not exist" : message);
  switch (code) {
    case "DuplicateLoadBalancerName":
      return conflict("LOAD_BALANCER_ALREADY_EXISTS", "A load balancer with this name already exists");
    case "DuplicateTargetGroupName":
      return conflict("TARGET_GROUP_ALREADY_EXISTS", "A target group with this name already exists");
    case "DuplicateListener":
      return conflict("LISTENER_ALREADY_EXISTS", "The load balancer already has a listener on this port");
    case "PriorityInUse":
      return conflict("PRIORITY_IN_USE", "Another rule of the listener has this priority");
    case "TooManyRules":
      return conflict("TOO_MANY_RULES", "A load balancer has at most 100 rules");
    case "ResourceInUse":
      return conflict("TARGET_GROUP_IN_USE", "A listener or a rule still forwards to this target group");
    case "IncompatibleProtocols":
      return fieldError("action", "The target group's protocol doesn't fit this listener");
    case "TargetGroupAssociationLimit":
      return fieldError("action", "Another load balancer already uses the target group");
    case "InvalidLoadBalancerAction":
      return fieldError("action", message);
    case "TargetGroupNotFound":
      return fieldError("action", "The target group does not exist");
    default:
      return err;
  }
}

export async function explained<TResult>(call: Promise<TResult>): Promise<TResult> {
  try {
    return await call;
  } catch (err) {
    throw explain(err);
  }
}
