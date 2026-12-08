//! `/api/v1/cloudtrail/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::CloudTrailUseCases;

pub mod dto;
mod handlers;

#[derive(Clone)]
pub struct CloudTrailState {
    pub use_cases: CloudTrailUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    CloudTrailState: FromRef<S>,
{
    Router::new()
        .route("/events", get(handlers::list_events))
        .route("/events/detail", get(handlers::get_event))
        .route(
            "/trails",
            get(handlers::list_trails)
                .put(handlers::put_trail)
                .delete(handlers::delete_trail),
        )
        .route("/trails/detail", get(handlers::get_trail))
        .route("/trails/logging", post(handlers::set_logging))
        .route("/trails/selectors", post(handlers::put_selectors))
        .route("/bucket-policy", post(handlers::add_bucket_policy))
}
