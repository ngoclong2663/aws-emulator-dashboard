//! Request DTOs. Responses are the domain's read models.

use serde::Deserialize;
use validator::Validate;

/// ARNs contain "/" and ":", so they travel as `?arn=`.
#[derive(Deserialize, Validate)]
pub struct ArnQuery {
    #[serde(default)]
    pub arn: String,
}

/// Absent means "any"; present but empty is an error, as in the Next.js API.
#[derive(Deserialize, Validate)]
pub struct FilterQuery {
    #[validate(length(min = 1, message = "Not a VPC ID"))]
    pub vpc: Option<String>,
    #[validate(length(min = 1, message = "Not an instance ID"))]
    pub instance: Option<String>,
}
