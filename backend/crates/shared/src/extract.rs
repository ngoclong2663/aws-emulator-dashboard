//! Extractors that deserialize and validate before a handler runs.

use axum::{
    Json,
    extract::{FromRequest, FromRequestParts, Query, Request},
    http::{header, request::Parts},
};
use serde::{Deserialize, de::DeserializeOwned};
use validator::Validate;

use crate::error::AppError;

/// JSON body, deserialized and validated. Rejections use the error contract.
pub struct ValidatedJson<T>(pub T);

impl<S, T> FromRequest<S> for ValidatedJson<T>
where
    S: Send + Sync,
    T: DeserializeOwned + Validate,
{
    type Rejection = AppError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        let Json(value) = Json::<T>::from_request(req, state)
            .await
            .map_err(|e| AppError::form(e.body_text()))?;
        value.validate().map_err(AppError::from_validation)?;
        Ok(Self(value))
    }
}

/// Query string, deserialized and validated.
pub struct ValidatedQuery<T>(pub T);

impl<S, T> FromRequestParts<S> for ValidatedQuery<T>
where
    S: Send + Sync,
    T: DeserializeOwned + Validate,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let Query(value) = Query::<T>::from_request_parts(parts, state)
            .await
            .map_err(|e| AppError::form(e.body_text()))?;
        value.validate().map_err(AppError::from_validation)?;
        Ok(Self(value))
    }
}

/// For responses that carry secret values: never stored by the browser or a proxy.
pub const NO_STORE: [(header::HeaderName, &str); 1] = [(header::CACHE_CONTROL, "no-store")];

/// A `true` / `false` query parameter.
#[derive(Debug, Clone, Copy, Default, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Flag {
    True,
    #[default]
    False,
}

impl Flag {
    /// For `#[serde(default = "Flag::yes")]`.
    pub fn yes() -> Self {
        Self::True
    }

    pub fn is_true(self) -> bool {
        self == Self::True
    }
}
