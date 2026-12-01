use aws_sdk_s3::error::{DisplayErrorContext, ProvideErrorMetadata};
use aws_smithy_runtime_api::client::{orchestrator::HttpResponse, result::SdkError};
use axum::http::StatusCode;
use serde_json::json;

use crate::error::AppError;

/// What went wrong in one AWS SDK call, independent of the operation's error type.
#[derive(Debug, thiserror::Error)]
#[error("{message}")]
pub struct AwsFailure {
    pub code: Option<String>,
    pub status: Option<u16>,
    pub message: String,
    pub network: bool,
}

/// Converts any SDK error into an [`AwsFailure`].
pub fn aws_failure<E>(err: SdkError<E, HttpResponse>) -> AwsFailure
where
    E: ProvideErrorMetadata + std::error::Error + Send + Sync + 'static,
{
    let network = matches!(
        err,
        SdkError::DispatchFailure(_) | SdkError::TimeoutError(_)
    );
    let status = err.raw_response().map(|r| r.status().as_u16());
    let code = err.code().map(str::to_owned);
    let message = err
        .message()
        .map(str::to_owned)
        .unwrap_or_else(|| DisplayErrorContext(&err).to_string());
    AwsFailure {
        code,
        status,
        message,
        network,
    }
}

/// One mapping for every service, the same codes as the Next.js layer's `api-error.ts`.
impl From<AwsFailure> for AppError {
    fn from(f: AwsFailure) -> Self {
        let msg = f.message.clone();
        if f.network {
            if msg.to_lowercase().contains("certificate") {
                return AppError::unavailable(
                    "EMULATOR_TLS_ERROR",
                    "The emulator certificate was rejected",
                )
                .with_source(f);
            }
            return AppError::unavailable("EMULATOR_UNREACHABLE", "AWS Emulator did not answer")
                .with_source(f);
        }
        let code = f.code.as_deref().unwrap_or("");
        let e = match code {
            "NoSuchBucket" => AppError::not_found("BUCKET_NOT_FOUND", "The bucket does not exist"),
            "NoSuchKey" | "NotFound" => {
                AppError::not_found("OBJECT_NOT_FOUND", "The object does not exist")
            }
            "BucketNotEmpty" => AppError::conflict(
                "BUCKET_NOT_EMPTY",
                "The bucket still holds objects or versions",
            ),
            "BucketAlreadyExists" | "BucketAlreadyOwnedByYou" => AppError::conflict(
                "BUCKET_ALREADY_EXISTS",
                "A bucket with this name already exists",
            ),
            "InvalidBucketName" => AppError::bad_request("INVALID_BUCKET_NAME", msg),
            "AccessDenied" => AppError::new(
                StatusCode::FORBIDDEN,
                "ACCESS_DENIED",
                "A policy denied this request. Check the bucket policy.",
            )
            .with_details(json!({ "awsMessage": msg })),
            "MalformedPolicy" | "MalformedPolicyDocument" | "MalformedPolicyDocumentException" => {
                AppError::bad_request("MALFORMED_POLICY", msg)
            }
            "NoSuchBucketPolicy" | "NoSuchTagSet" | "NoSuchCORSConfiguration" => {
                AppError::not_found("NOT_CONFIGURED", msg)
            }
            "ResourceNotFoundException" => {
                AppError::not_found("TABLE_NOT_FOUND", "The table does not exist")
            }
            "ResourceInUseException" => AppError::conflict("TABLE_IN_USE", msg),
            "DuplicateItemException" => AppError::conflict(
                "ITEM_ALREADY_EXISTS",
                "An item with this key already exists",
            ),
            "ConditionalCheckFailedException" => AppError::conflict(
                "CONDITION_FAILED",
                "The condition on this write was not met",
            ),
            "TransactionCanceledException" => AppError::conflict("TRANSACTION_CANCELED", msg),
            "NoSuchEntity" | "NoSuchEntityException" => AppError::not_found("IAM_NOT_FOUND", msg),
            "EntityAlreadyExists" | "EntityAlreadyExistsException" => {
                AppError::conflict("IAM_ALREADY_EXISTS", msg)
            }
            "DeleteConflict" | "DeleteConflictException" => {
                AppError::conflict("IAM_DELETE_CONFLICT", msg)
            }
            "LimitExceeded" | "LimitExceededException" => {
                AppError::conflict("IAM_LIMIT_EXCEEDED", msg)
            }
            "UnmodifiableEntity" | "UnmodifiableEntityException" => {
                AppError::conflict("IAM_UNMODIFIABLE", msg)
            }
            // EC2. A missing instance or template is "NotFound" in some calls and "Malformed" in
            // others (measured).
            "InvalidInstanceID.NotFound" | "InvalidInstanceID.Malformed" => {
                AppError::not_found("INSTANCE_NOT_FOUND", "The instance does not exist")
            }
            "InvalidLaunchTemplateId.NotFound"
            | "InvalidLaunchTemplateId.Malformed"
            | "InvalidLaunchTemplateId.VersionNotFound" => AppError::not_found(
                "LAUNCH_TEMPLATE_NOT_FOUND",
                "The launch template, or this version of it, does not exist",
            ),
            "InvalidKeyPair.NotFound" => {
                AppError::not_found("KEY_PAIR_NOT_FOUND", "The key pair does not exist")
            }
            "InvalidKeyPair.Duplicate" => AppError::conflict(
                "KEY_PAIR_ALREADY_EXISTS",
                "A key pair with this name already exists",
            ),
            "IncorrectInstanceState" => AppError::conflict("INCORRECT_INSTANCE_STATE", msg),
            "OperationNotPermitted" => AppError::conflict(
                "TERMINATION_PROTECTED",
                "An instance has termination protection. Turn it off first.",
            ),
            "InvalidInstanceAttributeValue" | "InvalidParameter" | "ValidationError" => {
                AppError::bad_request("AWS_VALIDATION_ERROR", msg)
            }
            // VPC
            "InvalidVpcID.NotFound" => {
                AppError::not_found("VPC_NOT_FOUND", "The VPC does not exist")
            }
            "InvalidSubnet.Conflict" => {
                AppError::bad_request("CIDR_CONFLICT", "This range overlaps another subnet")
                    .with_details(json!({ "fields": { "cidr": ["Overlaps another subnet"] } }))
            }
            "InvalidSubnet.Range" | "InvalidVpc.Range" => AppError::bad_request(
                "CIDR_OUT_OF_RANGE",
                "This range isn't inside the VPC, or its size isn't allowed",
            )
            .with_details(
                json!({ "fields": { "cidr": ["Not inside the VPC, or not an allowed size"] } }),
            ),
            "DependencyViolation" => AppError::conflict("DEPENDENCY_VIOLATION", msg),
            "CannotDelete" => AppError::conflict("CANNOT_DELETE", msg),
            "InvalidGroup.Duplicate" => AppError::conflict(
                "SECURITY_GROUP_ALREADY_EXISTS",
                "A security group with this name already exists in the VPC",
            ),
            "InvalidPermission.Duplicate" => AppError::conflict(
                "RULE_ALREADY_EXISTS",
                "The security group already has this rule",
            ),
            "RouteAlreadyExists" => AppError::conflict(
                "ROUTE_ALREADY_EXISTS",
                "The route table already has a route to this destination",
            ),
            "Resource.AlreadyAssociated" => AppError::conflict("ALREADY_ASSOCIATED", msg),
            "LoadBalancerNotFound" => AppError::not_found(
                "LOAD_BALANCER_NOT_FOUND",
                "The load balancer does not exist",
            ),
            "TargetGroupNotFound" => {
                AppError::not_found("TARGET_GROUP_NOT_FOUND", "The target group does not exist")
            }
            "ListenerNotFound" => {
                AppError::not_found("LISTENER_NOT_FOUND", "The listener does not exist")
            }
            "RuleNotFound" => AppError::not_found("RULE_NOT_FOUND", "The rule does not exist"),
            "DBInstanceNotFound" | "DBClusterNotFoundFault" => {
                AppError::not_found("DATABASE_NOT_FOUND", "The database does not exist")
            }
            "ReplicationGroupNotFoundFault"
            | "CacheClusterNotFound"
            | "ServerlessCacheNotFoundFault" => {
                AppError::not_found("CACHE_NOT_FOUND", "The cache does not exist")
            }
            "CacheParameterGroupNotFound" => AppError::not_found(
                "PARAMETER_GROUP_NOT_FOUND",
                "The parameter group does not exist",
            ),
            "DBInstanceAlreadyExists" => AppError::conflict(
                "DATABASE_ALREADY_EXISTS",
                "A database with this identifier already exists",
            ),
            "DBSnapshotNotFound" => {
                AppError::not_found("SNAPSHOT_NOT_FOUND", "The snapshot does not exist")
            }
            "DBSnapshotAlreadyExists" => AppError::conflict(
                "SNAPSHOT_ALREADY_EXISTS",
                "A snapshot with this identifier already exists",
            ),
            "InvalidDBInstanceState" => AppError::conflict("INVALID_DATABASE_STATE", msg),
            "DBLogFileNotFoundFault" => {
                AppError::not_found("LOG_FILE_NOT_FOUND", "The database has no such log file")
            }
            "DBParameterGroupNotFound" => AppError::not_found(
                "PARAMETER_GROUP_NOT_FOUND",
                "The parameter group does not exist",
            ),
            "ParameterNotFound" => {
                AppError::not_found("PARAMETER_NOT_FOUND", "The parameter does not exist")
            }
            "ParameterVersionNotFound" => AppError::not_found(
                "PARAMETER_VERSION_NOT_FOUND",
                "The parameter has no such version or label",
            ),
            "ParameterAlreadyExists" => AppError::conflict(
                "PARAMETER_ALREADY_EXISTS",
                "A parameter with this name already exists",
            ),
            "QueueDoesNotExist" | "AWS.SimpleQueueService.NonExistentQueue" => {
                AppError::not_found("QUEUE_NOT_FOUND", "The queue does not exist")
            }
            "QueueNameExists" | "QueueAlreadyExists" => {
                AppError::conflict("QUEUE_ALREADY_EXISTS", msg)
            }
            "PurgeQueueInProgress" | "AWS.SimpleQueueService.PurgeQueueInProgress" => {
                AppError::conflict(
                    "PURGE_IN_PROGRESS",
                    "A queue can be purged once every 60 seconds",
                )
            }
            "InvalidParameterValue" if msg.to_lowercase().contains("message must be shorter") => {
                AppError::bad_request("MESSAGE_TOO_LARGE", "A message can be at most 1 MiB")
            }
            "InvalidParameterValue" if msg.to_lowercase().contains("dead letter queue") => {
                AppError::bad_request(
                    "NOT_A_DEAD_LETTER_QUEUE",
                    "This queue isn't a dead-letter queue for any queue",
                )
            }
            "InvalidParameterValue" | "MissingParameter" => {
                AppError::bad_request("AWS_VALIDATION_ERROR", msg)
            }
            "NotImplemented" => AppError::new(
                StatusCode::NOT_IMPLEMENTED,
                "NOT_IMPLEMENTED_IN_EMULATOR",
                "AWS Emulator does not support this operation yet",
            ),
            "InvalidAccessKeyId" | "SignatureDoesNotMatch" | "UnrecognizedClientException" => {
                AppError::unavailable(
                    "EMULATOR_AUTH_ERROR",
                    "The emulator rejected the console's credentials. It may have restarted.",
                )
            }
            "ValidationException" if msg.contains("maximum of") && msg.contains("objects") => {
                AppError::conflict(
                    "BUCKET_OBJECT_LIMIT",
                    "The bucket is full: the emulator keeps at most 1,000 objects per bucket",
                )
                .with_details(json!({ "awsMessage": msg }))
            }
            "ValidationException" if msg.to_lowercase().contains("item size has exceeded") => {
                AppError::bad_request("ITEM_TOO_LARGE", "An item can be at most 400 KB")
            }
            "ValidationException"
                if msg
                    .to_lowercase()
                    .contains("support a maximum parameter value of") =>
            {
                AppError::bad_request(
                    "PARAMETER_TOO_LARGE",
                    "A value can be at most 4 KB (Standard tier) or 8 KB (Advanced tier)",
                )
            }
            "ValidationException"
                if msg
                    .to_lowercase()
                    .contains("modified multiple times within a fixed interval") =>
            {
                AppError::conflict(
                    "TTL_CHANGED_RECENTLY",
                    "TTL was changed a moment ago. DynamoDB allows one change at a time: try again later.",
                )
            }
            "ValidationException" if msg.to_lowercase().contains("index which already exists") => {
                AppError::conflict(
                    "INDEX_ALREADY_EXISTS",
                    "The table already has an index with this name",
                )
            }
            "ValidationException" if msg.to_lowercase().contains("protected against deletion") => {
                AppError::conflict(
                    "DELETION_PROTECTED",
                    "The table has deletion protection. Turn it off first.",
                )
            }
            "ValidationException" => AppError::bad_request("AWS_VALIDATION_ERROR", msg),
            // EC2 names every missing resource its own way: InvalidRouteTableID.NotFound, InvalidGroup.NotFound...
            other if other.starts_with("Invalid") && other.ends_with(".NotFound") => {
                AppError::not_found("VPC_RESOURCE_NOT_FOUND", msg)
            }
            _ => match f.status {
                Some(413) => AppError::new(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "PAYLOAD_TOO_LARGE",
                    "The emulator accepts at most 16 MiB per request",
                ),
                Some(s) if (400..500).contains(&s) => AppError::new(
                    StatusCode::from_u16(s).unwrap_or(StatusCode::BAD_REQUEST),
                    "AWS_CLIENT_ERROR",
                    msg,
                )
                .with_details(json!({ "awsCode": code })),
                Some(_) => AppError::new(StatusCode::BAD_GATEWAY, "AWS_SERVER_ERROR", msg)
                    .with_details(json!({ "awsCode": code })),
                None => AppError::internal(anyhow::anyhow!(msg.clone())),
            },
        };
        e.with_source(f)
    }
}

impl From<super::EmulatorFilesError> for AppError {
    fn from(err: super::EmulatorFilesError) -> Self {
        match &err {
            super::EmulatorFilesError::Missing(dir) => {
                AppError::unavailable("EMULATOR_NOT_RUNNING", "AWS Emulator is not running")
                    .with_details(json!({ "filesDir": dir.display().to_string() }))
            }
            super::EmulatorFilesError::Malformed => {
                AppError::unavailable("EMULATOR_CREDENTIALS_INVALID", err.to_string())
            }
            super::EmulatorFilesError::Tls(_) => {
                AppError::unavailable("EMULATOR_TLS_ERROR", err.to_string())
            }
        }
        .with_source(anyhow::anyhow!(err.to_string()))
    }
}
