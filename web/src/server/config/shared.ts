import "server-only";

import { ApiError } from "@/server/http/api-error";
import { codeOf, messageOf } from "@/server/cloudtrail/shared";

export { check, iso } from "@/server/cloudtrail/shared";

/** AWS Config's errors, as the console's. */
export async function config<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err) || "AWS Config refused the request";
    if (code === "NoSuchConfigRuleException") throw new ApiError(404, "RULE_NOT_FOUND", "The rule does not exist");
    if (code === "NoSuchConfigurationRecorderException") throw new ApiError(404, "RECORDER_NOT_FOUND", "There is no configuration recorder");
    if (code === "ResourceNotDiscoveredException") throw new ApiError(404, "RESOURCE_NOT_FOUND", message);
    if (code === "NoAvailableDeliveryChannelException") throw new ApiError(400, "NO_DELIVERY_CHANNEL", message);
    if (code === "InsufficientDeliveryPolicyException" && /assume role/i.test(message)) throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    if (code === "InsufficientDeliveryPolicyException") throw new ApiError(400, "BUCKET_POLICY_MISSING", message);
    if (code === "NoSuchBucketException") throw new ApiError(404, "BUCKET_NOT_FOUND", message);
    if (/Exception$/.test(code)) throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    throw err;
  }
}

/** "https://127.0.0.1:9397/000000000000/q" → "q"; a bucket's name stays. */
export const nameOf = (type: string, id: string) => (type === "AWS::SQS::Queue" ? (id.split("/").pop() ?? id) : id);

export function hrefOf(type: string, id: string): string | null {
  if (type === "AWS::S3::Bucket") return `/s3/${encodeURIComponent(id)}`;
  if (type === "AWS::SQS::Queue") return `/sqs/${encodeURIComponent(nameOf(type, id))}`;
  return null;
}

export const resourceHref = (type: string, id: string) => `/config/resource?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
