//! `/api/v1/cloudfront/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::CloudFrontUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct CloudFrontState {
    pub use_cases: CloudFrontUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    CloudFrontState: FromRef<S>,
{
    Router::new()
        .route(
            "/distributions",
            get(handlers::list_distributions).put(handlers::update_distribution),
        )
        .route("/distributions/detail", get(handlers::get_distribution))
        .route("/request", post(handlers::request_through))
        .route("/invalidations", post(handlers::create_invalidation))
        .route("/functions/test", post(handlers::test_function))
}
