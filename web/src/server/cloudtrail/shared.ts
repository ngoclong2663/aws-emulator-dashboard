import "server-only";

import { GetCallerIdentityCommand } from "@aws-sdk/client-sts";

import type { TCheck, TCheckResult } from "@/features/cloudtrail/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

export const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
export const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();

export const iso = (d: Date | undefined | null) => (d ? d.toISOString() : null);

/** "2026-12-08 06:50:59 UTC": a time inside a sentence. */
export const utc = (isoText: string) => isoText.replace("T", " ").replace(/(\.\d+)?Z$/, " UTC");
export const check = (step: string, result: TCheckResult, text: string): TCheck => ({ step, result, text });

/** The emulator's account ID, from STS. */
export async function accountId(): Promise<string> {
  const { sts } = await getClients();
  return (await sts.send(new GetCallerIdentityCommand({}))).Account ?? "000000000000";
}

/** CloudTrail's errors, as the console's. */
export async function trail<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err) || "CloudTrail refused the request";
    if (code === "TrailNotFoundException") throw new ApiError(404, "TRAIL_NOT_FOUND", "The trail does not exist");
    if (code === "TrailAlreadyExistsException") throw new ApiError(409, "TRAIL_EXISTS", "A trail with this name already exists");
    if (code === "S3BucketDoesNotExistException") throw new ApiError(404, "BUCKET_NOT_FOUND", message);
    if (code === "InsufficientS3BucketPolicyException") throw new ApiError(400, "BUCKET_POLICY_MISSING", message);
    if (/Exception$/.test(code)) throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    throw err;
  }
}

const SERVICE_LABELS: Record<string, string> = {
  s3: "S3",
  sqs: "SQS",
  sns: "SNS",
  dynamodb: "DynamoDB",
  iam: "IAM",
  sts: "STS",
  lambda: "Lambda",
  ec2: "EC2",
  elasticloadbalancing: "ELB",
  autoscaling: "Auto Scaling",
  rds: "RDS",
  elasticache: "ElastiCache",
  events: "EventBridge",
  scheduler: "EventBridge Scheduler",
  logs: "CloudWatch Logs",
  monitoring: "CloudWatch",
  ssm: "Systems Manager",
  secretsmanager: "Secrets Manager",
  kms: "KMS",
  kinesis: "Kinesis",
  states: "Step Functions",
  "cognito-idp": "Cognito user pools",
  "cognito-identity": "Cognito identity pools",
  apigateway: "API Gateway",
  cloudfront: "CloudFront",
  route53: "Route 53",
  cloudtrail: "CloudTrail",
  config: "Config",
  elasticfilesystem: "EFS",
  tagging: "Resource Groups Tagging",
};

/** "sqs.amazonaws.com" → "SQS". */
export const serviceOf = (source: string) => {
  const short = source.replace(/\.amazonaws\.com$/, "");
  return SERVICE_LABELS[short] ?? short;
};

/** "sqs" → "sqs.amazonaws.com"; a full event source is kept. */
export const eventSourceOf = (service: string) => (service.includes(".") ? service.toLowerCase() : `${service.toLowerCase()}.amazonaws.com`);
