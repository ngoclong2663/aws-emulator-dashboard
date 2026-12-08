//! AWS Config's errors, mapped as `web/src/server/config/shared.ts` does. The error type is
//! CloudTrail's ([`AuditError`]).

pub use cloudtrail::error::AuditError;
use cloudtrail::error::message_or;
use shared::error::AppError;

/// `config(work)`: AWS Config's errors, as the console's.
pub fn config(err: AuditError) -> AuditError {
    let AuditError::Aws(f) = &err else {
        return err;
    };
    let message = message_or(f, "AWS Config refused the request");
    let refused = match f.code.as_deref().unwrap_or_default() {
        "NoSuchConfigRuleException" => {
            AppError::not_found("RULE_NOT_FOUND", "The rule does not exist")
        }
        "NoSuchConfigurationRecorderException" => {
            AppError::not_found("RECORDER_NOT_FOUND", "There is no configuration recorder")
        }
        "ResourceNotDiscoveredException" => AppError::not_found("RESOURCE_NOT_FOUND", message),
        "NoAvailableDeliveryChannelException" => {
            AppError::bad_request("NO_DELIVERY_CHANNEL", message)
        }
        "InsufficientDeliveryPolicyException" if message.to_lowercase().contains("assume role") => {
            AppError::bad_request("AWS_VALIDATION_ERROR", message)
        }
        "InsufficientDeliveryPolicyException" => {
            AppError::bad_request("BUCKET_POLICY_MISSING", message)
        }
        "NoSuchBucketException" => AppError::not_found("BUCKET_NOT_FOUND", message),
        code if code.ends_with("Exception") => {
            AppError::bad_request("AWS_VALIDATION_ERROR", message)
        }
        _ => return err,
    };
    AuditError::Refused(refused)
}

#[cfg(test)]
mod tests {
    use shared::aws::AwsFailure;

    use super::*;

    fn mapped(code: &str, message: &str) -> AppError {
        config(AuditError::Aws(AwsFailure {
            code: Some(code.to_owned()),
            status: Some(400),
            message: message.to_owned(),
            network: false,
        }))
        .into()
    }

    #[test]
    fn maps_config_refusals() {
        let cases = [
            ("NoSuchConfigRuleException", "x", "RULE_NOT_FOUND", 404),
            (
                "NoSuchConfigurationRecorderException",
                "x",
                "RECORDER_NOT_FOUND",
                404,
            ),
            (
                "ResourceNotDiscoveredException",
                "x",
                "RESOURCE_NOT_FOUND",
                404,
            ),
            (
                "NoAvailableDeliveryChannelException",
                "x",
                "NO_DELIVERY_CHANNEL",
                400,
            ),
            (
                "InsufficientDeliveryPolicyException",
                "Unable to Assume Role",
                "AWS_VALIDATION_ERROR",
                400,
            ),
            (
                "InsufficientDeliveryPolicyException",
                "no acl",
                "BUCKET_POLICY_MISSING",
                400,
            ),
            ("NoSuchBucketException", "x", "BUCKET_NOT_FOUND", 404),
            ("InvalidRoleException", "x", "AWS_VALIDATION_ERROR", 400),
            ("NoSuchEntity", "x", "IAM_NOT_FOUND", 404),
        ];
        for (code, message, want, status) in cases {
            let e = mapped(code, message);
            assert_eq!((e.code, e.status.as_u16()), (want, status), "{code}");
        }
        assert_eq!(
            mapped("NoSuchConfigRuleException", "").message,
            "The rule does not exist"
        );
        assert_eq!(
            mapped("NoSuchBucketException", "").message,
            "AWS Config refused the request"
        );
    }
}
