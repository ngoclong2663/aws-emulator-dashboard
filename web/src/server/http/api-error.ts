import "server-only";

import { z } from "zod";

import type { TApiErrorBody } from "@/types/api";

/** An error with a stable code, rendered as `{ error: { code, message, details } }`. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type TAwsLikeError = {
  name?: string;
  code?: string;
  message?: string;
  $metadata?: { httpStatusCode?: number };
  $fault?: string;
};

const NETWORK_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ETIMEDOUT", "EPIPE"]);

/** Maps an AWS SDK error from the emulator to an ApiError. */
function fromAws(err: TAwsLikeError): ApiError | undefined {
  const name = err.name ?? "";
  const status = err.$metadata?.httpStatusCode;
  const message = err.message ?? name;

  if (NETWORK_CODES.has(err.code ?? "") || NETWORK_CODES.has(name) || name === "TimeoutError") {
    return new ApiError(503, "EMULATOR_UNREACHABLE", "AWS Emulator did not answer");
  }
  if (/certificate|self[- ]signed|altnames/i.test(message)) {
    return new ApiError(503, "EMULATOR_TLS_ERROR", "The emulator certificate was rejected. Restart the console after restarting the emulator.");
  }

  switch (name) {
    case "NoSuchBucket":
      return new ApiError(404, "BUCKET_NOT_FOUND", "The bucket does not exist");
    case "NoSuchKey":
    case "NotFound":
      return new ApiError(404, "OBJECT_NOT_FOUND", "The object does not exist");
    case "BucketNotEmpty":
      return new ApiError(409, "BUCKET_NOT_EMPTY", "The bucket still holds objects or versions");
    case "BucketAlreadyExists":
    case "BucketAlreadyOwnedByYou":
      return new ApiError(409, "BUCKET_ALREADY_EXISTS", "A bucket with this name already exists");
    case "InvalidBucketName":
      return new ApiError(400, "INVALID_BUCKET_NAME", message);
    case "AccessDenied":
      return new ApiError(403, "ACCESS_DENIED", "A policy denied this request. Check the bucket policy.", {
        awsMessage: message,
      });
    case "MalformedPolicy":
      return new ApiError(400, "MALFORMED_POLICY", message);
    case "NoSuchBucketPolicy":
    case "NoSuchTagSet":
    case "NoSuchCORSConfiguration":
      return new ApiError(404, "NOT_CONFIGURED", message);
    case "ResourceNotFoundException":
      return new ApiError(404, "TABLE_NOT_FOUND", "The table does not exist");
    case "ResourceInUseException":
      return new ApiError(409, "TABLE_IN_USE", message);
    case "DuplicateItemException":
      return new ApiError(409, "ITEM_ALREADY_EXISTS", "An item with this key already exists");
    case "ConditionalCheckFailedException":
      return new ApiError(409, "CONDITION_FAILED", "The condition on this write was not met");
    case "TransactionCanceledException":
      return new ApiError(409, "TRANSACTION_CANCELED", message);
    case "QueueDoesNotExist":
    case "AWS.SimpleQueueService.NonExistentQueue":
      return new ApiError(404, "QUEUE_NOT_FOUND", "The queue does not exist");
    case "QueueNameExists":
    case "QueueAlreadyExists":
      return new ApiError(409, "QUEUE_ALREADY_EXISTS", message);
    case "PurgeQueueInProgress":
    case "AWS.SimpleQueueService.PurgeQueueInProgress":
      return new ApiError(409, "PURGE_IN_PROGRESS", "A queue can be purged once every 60 seconds");
    case "InvalidParameterValue":
      if (/message must be shorter/i.test(message)) return new ApiError(400, "MESSAGE_TOO_LARGE", "A message can be at most 1 MiB");
      if (/dead letter queue/i.test(message)) return new ApiError(400, "NOT_A_DEAD_LETTER_QUEUE", "This queue isn't a dead-letter queue for any queue");
      return new ApiError(400, "AWS_VALIDATION_ERROR", message);
    case "MissingParameter":
      return new ApiError(400, "AWS_VALIDATION_ERROR", message);
    // EC2. A missing instance or template is "NotFound" in some calls and "Malformed" in others (measured).
    case "InvalidInstanceID.NotFound":
    case "InvalidInstanceID.Malformed":
      return new ApiError(404, "INSTANCE_NOT_FOUND", "The instance does not exist");
    case "InvalidLaunchTemplateId.NotFound":
    case "InvalidLaunchTemplateId.Malformed":
    case "InvalidLaunchTemplateId.VersionNotFound":
      return new ApiError(404, "LAUNCH_TEMPLATE_NOT_FOUND", "The launch template, or this version of it, does not exist");
    case "InvalidKeyPair.NotFound":
      return new ApiError(404, "KEY_PAIR_NOT_FOUND", "The key pair does not exist");
    case "InvalidKeyPair.Duplicate":
      return new ApiError(409, "KEY_PAIR_ALREADY_EXISTS", "A key pair with this name already exists");
    case "IncorrectInstanceState":
      return new ApiError(409, "INCORRECT_INSTANCE_STATE", message);
    case "OperationNotPermitted":
      return new ApiError(409, "TERMINATION_PROTECTED", "An instance has termination protection. Turn it off first.");
    case "InvalidInstanceAttributeValue":
    case "ValidationError":
    case "InvalidParameter":
      return new ApiError(400, "AWS_VALIDATION_ERROR", message);
    // VPC
    case "InvalidVpcID.NotFound":
      return new ApiError(404, "VPC_NOT_FOUND", "The VPC does not exist");
    case "InvalidSubnet.Conflict":
      return new ApiError(400, "CIDR_CONFLICT", "This range overlaps another subnet", { fields: { cidr: ["Overlaps another subnet"] } });
    case "InvalidSubnet.Range":
    case "InvalidVpc.Range":
      return new ApiError(400, "CIDR_OUT_OF_RANGE", "This range isn't inside the VPC, or its size isn't allowed", {
        fields: { cidr: ["Not inside the VPC, or not an allowed size"] },
      });
    case "DependencyViolation":
      return new ApiError(409, "DEPENDENCY_VIOLATION", message);
    case "CannotDelete":
      return new ApiError(409, "CANNOT_DELETE", message);
    case "InvalidGroup.Duplicate":
      return new ApiError(409, "SECURITY_GROUP_ALREADY_EXISTS", "A security group with this name already exists in the VPC");
    case "InvalidPermission.Duplicate":
      return new ApiError(409, "RULE_ALREADY_EXISTS", "The security group already has this rule");
    case "RouteAlreadyExists":
      return new ApiError(409, "ROUTE_ALREADY_EXISTS", "The route table already has a route to this destination");
    case "Resource.AlreadyAssociated":
      return new ApiError(409, "ALREADY_ASSOCIATED", message);
    // Load balancing. The SDK adds "Exception" to the codes it knows.
    case "LoadBalancerNotFound":
    case "LoadBalancerNotFoundException":
      return new ApiError(404, "LOAD_BALANCER_NOT_FOUND", "The load balancer does not exist");
    case "TargetGroupNotFound":
    case "TargetGroupNotFoundException":
      return new ApiError(404, "TARGET_GROUP_NOT_FOUND", "The target group does not exist");
    case "ListenerNotFound":
    case "ListenerNotFoundException":
      return new ApiError(404, "LISTENER_NOT_FOUND", "The listener does not exist");
    case "RuleNotFound":
    case "RuleNotFoundException":
      return new ApiError(404, "RULE_NOT_FOUND", "The rule does not exist");
    // ElastiCache. The emulator leaves "Fault" out of some codes.
    case "ReplicationGroupNotFoundFault":
    case "CacheClusterNotFound":
    case "CacheClusterNotFoundFault":
    case "ServerlessCacheNotFoundFault":
      return new ApiError(404, "CACHE_NOT_FOUND", "The cache does not exist");
    case "CacheParameterGroupNotFound":
    case "CacheParameterGroupNotFoundFault":
      return new ApiError(404, "PARAMETER_GROUP_NOT_FOUND", "The parameter group does not exist");
    // RDS. The SDK adds "Fault" to some of the codes.
    case "DBInstanceNotFound":
    case "DBInstanceNotFoundFault":
    case "DBClusterNotFoundFault":
      return new ApiError(404, "DATABASE_NOT_FOUND", "The database does not exist");
    case "DBLogFileNotFoundFault":
      return new ApiError(404, "LOG_FILE_NOT_FOUND", "The database has no such log file");
    case "DBInstanceAlreadyExists":
    case "DBInstanceAlreadyExistsFault":
      return new ApiError(409, "DATABASE_ALREADY_EXISTS", "A database with this identifier already exists");
    case "DBSnapshotNotFound":
    case "DBSnapshotNotFoundFault":
      return new ApiError(404, "SNAPSHOT_NOT_FOUND", "The snapshot does not exist");
    case "DBSnapshotAlreadyExists":
    case "DBSnapshotAlreadyExistsFault":
      return new ApiError(409, "SNAPSHOT_ALREADY_EXISTS", "A snapshot with this identifier already exists");
    case "InvalidDBInstanceState":
    case "InvalidDBInstanceStateFault":
      return new ApiError(409, "INVALID_DATABASE_STATE", message);
    case "DBParameterGroupNotFound":
    case "DBParameterGroupNotFoundFault":
      return new ApiError(404, "PARAMETER_GROUP_NOT_FOUND", "The parameter group does not exist");
    case "ParameterNotFound":
      return new ApiError(404, "PARAMETER_NOT_FOUND", "The parameter does not exist");
    case "ParameterVersionNotFound":
      return new ApiError(404, "PARAMETER_VERSION_NOT_FOUND", "The parameter has no such version or label");
    case "ParameterAlreadyExists":
      return new ApiError(409, "PARAMETER_ALREADY_EXISTS", "A parameter with this name already exists");
    case "NoSuchEntity":
    case "NoSuchEntityException":
      return new ApiError(404, "IAM_NOT_FOUND", message);
    case "EntityAlreadyExists":
    case "EntityAlreadyExistsException":
      return new ApiError(409, "IAM_ALREADY_EXISTS", message);
    case "DeleteConflict":
    case "DeleteConflictException":
      return new ApiError(409, "IAM_DELETE_CONFLICT", message);
    case "MalformedPolicyDocument":
    case "MalformedPolicyDocumentException":
      return new ApiError(400, "MALFORMED_POLICY", message);
    case "LimitExceeded":
    case "LimitExceededException":
      return new ApiError(409, "IAM_LIMIT_EXCEEDED", message);
    case "UnmodifiableEntity":
    case "UnmodifiableEntityException":
      return new ApiError(409, "IAM_UNMODIFIABLE", message);
    case "NotImplemented":
      return new ApiError(501, "NOT_IMPLEMENTED_IN_EMULATOR", "AWS Emulator does not support this operation yet");
    case "InvalidAccessKeyId":
    case "SignatureDoesNotMatch":
      return new ApiError(503, "EMULATOR_AUTH_ERROR", "The emulator rejected the console's credentials. It may have restarted.");
    case "ValidationException":
      if (/maximum of \d+ objects/i.test(message)) {
        return new ApiError(409, "BUCKET_OBJECT_LIMIT", "The bucket is full: the emulator keeps at most 1,000 objects per bucket", {
          awsMessage: message,
        });
      }
      if (/item size has exceeded/i.test(message)) {
        return new ApiError(400, "ITEM_TOO_LARGE", "An item can be at most 400 KB");
      }
      if (/modified multiple times within a fixed interval/i.test(message)) {
        return new ApiError(409, "TTL_CHANGED_RECENTLY", "TTL was changed a moment ago. DynamoDB allows one change at a time: try again later.");
      }
      if (/index which already exists/i.test(message)) {
        return new ApiError(409, "INDEX_ALREADY_EXISTS", "The table already has an index with this name");
      }
      if (/protected against deletion/i.test(message)) {
        return new ApiError(409, "DELETION_PROTECTED", "The table has deletion protection. Turn it off first.");
      }
      if (/support a maximum parameter value of/i.test(message)) {
        return new ApiError(400, "PARAMETER_TOO_LARGE", "A value can be at most 4 KB (Standard tier) or 8 KB (Advanced tier)");
      }
      return new ApiError(400, "AWS_VALIDATION_ERROR", message);
  }

  // EC2 names every missing resource its own way: InvalidRouteTableID.NotFound, InvalidGroup.NotFound...
  if (/^Invalid\w+\.NotFound$/.test(name)) {
    return new ApiError(404, "VPC_RESOURCE_NOT_FOUND", message);
  }
  if (status === 413) {
    return new ApiError(413, "PAYLOAD_TOO_LARGE", "The emulator accepts at most 16 MiB per request");
  }
  if (status && status >= 400 && status < 500) {
    return new ApiError(status, "AWS_CLIENT_ERROR", message, { awsCode: name });
  }
  if (status) {
    return new ApiError(502, "AWS_SERVER_ERROR", message, { awsCode: name });
  }
  return undefined;
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof z.ZodError) {
    const flat = z.flattenError(err);
    return new ApiError(400, "VALIDATION_FAILED", err.issues[0]?.message ?? "Request validation failed", {
      fields: flat.fieldErrors,
      ...(flat.formErrors.length > 0 ? { form: flat.formErrors } : {}),
    });
  }
  if (err && typeof err === "object") {
    const mapped = fromAws(err as TAwsLikeError);
    if (mapped) return mapped;
  }
  return new ApiError(500, "INTERNAL_ERROR", "Internal server error");
}

export function errorResponse(err: unknown): Response {
  const apiError = toApiError(err);
  if (apiError.status >= 500 && apiError.code === "INTERNAL_ERROR") {
    console.error("[api] unexpected error", err);
  }
  const body: TApiErrorBody = {
    error: { code: apiError.code, message: apiError.message, details: apiError.details },
  };
  return Response.json(body, { status: apiError.status });
}
