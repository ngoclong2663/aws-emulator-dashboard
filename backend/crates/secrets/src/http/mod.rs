//! `/api/v1/secrets/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::SecretsUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct SecretsState {
    pub use_cases: SecretsUseCases,
}

/// Names contain slashes, so the name or ARN travels as `?id=`.
pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    SecretsState: FromRef<S>,
{
    Router::new()
        .route(
            "/",
            get(handlers::list_secrets).post(handlers::create_secret),
        )
        .route(
            "/secret",
            get(handlers::get_secret)
                .patch(handlers::update_secret)
                .delete(handlers::delete_secret),
        )
        .route(
            "/secret/value",
            get(handlers::get_value).put(handlers::put_value),
        )
        .route("/secret/versions", get(handlers::list_versions))
        .route("/secret/restore", post(handlers::restore_secret))
        .route("/random-password", get(handlers::random_password))
}
