//! `/api/v1/ssm/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::SsmUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct SsmState {
    pub use_cases: SsmUseCases,
}

/// Names contain slashes, so they travel as `?name=`.
pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    SsmState: FromRef<S>,
{
    Router::new()
        .route(
            "/parameters",
            get(handlers::list_parameters)
                .post(handlers::create_parameter)
                .delete(handlers::delete_parameters),
        )
        .route(
            "/parameter",
            get(handlers::get_parameter)
                .put(handlers::update_parameter)
                .delete(handlers::delete_parameter),
        )
        .route("/parameter/value", get(handlers::get_value))
        .route("/parameter/history", get(handlers::get_history))
        .route("/parameter/labels", post(handlers::label_version))
        .route("/export", get(handlers::export_parameters))
}
