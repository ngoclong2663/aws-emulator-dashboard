use serde::Deserialize;
use validator::{Validate, ValidationError};

fn fail(message: &'static str) -> Result<(), ValidationError> {
    Err(ValidationError::new("invalid").with_message(message.into()))
}

/// AWS's limits: a key of 1 to 128 characters.
fn is_key(key: &str) -> Result<(), ValidationError> {
    match key.chars().count() {
        0 => fail("Choose a tag key"),
        1..=128 => Ok(()),
        _ => fail("A tag key is at most 128 characters"),
    }
}

/// A value of up to 256.
fn is_value(value: &str) -> Result<(), ValidationError> {
    if value.chars().count() <= 256 {
        Ok(())
    } else {
        fail("A tag value is at most 256 characters")
    }
}

/// No value: any value of the key.
#[derive(Debug, Deserialize, Validate)]
pub struct TaggedQuery {
    #[serde(default)]
    #[validate(custom(function = is_key))]
    pub key: String,
    #[validate(custom(function = is_value))]
    pub value: Option<String>,
}
