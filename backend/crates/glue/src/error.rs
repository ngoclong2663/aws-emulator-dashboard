//! Glue's errors, mapped as `web/src/server/glue/shared.ts` does. The error type is CloudTrail's
//! ([`AuditError`]).

pub use cloudtrail::error::AuditError;
use cloudtrail::error::message_or;
use shared::error::AppError;

/// `glue(work)`: Glue's errors, as the console's.
pub fn glue(err: AuditError) -> AuditError {
    let AuditError::Aws(f) = &err else {
        return err;
    };
    let message = message_or(f, "Glue refused the request");
    let refused = match f.code.as_deref().unwrap_or_default() {
        "EntityNotFoundException" if message.starts_with("Database ") => {
            AppError::not_found("DATABASE_NOT_FOUND", "The database does not exist")
        }
        "EntityNotFoundException" => {
            AppError::not_found("TABLE_NOT_FOUND", "The table does not exist")
        }
        "AlreadyExistsException" => AppError::conflict(
            "DATABASE_EXISTS",
            "A database with this name already exists",
        ),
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
        glue(AuditError::Aws(AwsFailure {
            code: Some(code.to_owned()),
            status: Some(400),
            message: message.to_owned(),
            network: false,
        }))
        .into()
    }

    #[test]
    fn maps_glue_refusals() {
        let cases = [
            (
                "EntityNotFoundException",
                "Database nope not found.",
                "DATABASE_NOT_FOUND",
                404,
            ),
            (
                "EntityNotFoundException",
                "Entity Not Found",
                "TABLE_NOT_FOUND",
                404,
            ),
            ("AlreadyExistsException", "x", "DATABASE_EXISTS", 409),
            ("InvalidInputException", "x", "AWS_VALIDATION_ERROR", 400),
            ("NoSuchBucket", "x", "BUCKET_NOT_FOUND", 404),
        ];
        for (code, message, want, status) in cases {
            let e = mapped(code, message);
            assert_eq!((e.code, e.status.as_u16()), (want, status), "{code}");
        }
        assert_eq!(
            mapped("InvalidInputException", "").message,
            "Glue refused the request"
        );
    }
}
