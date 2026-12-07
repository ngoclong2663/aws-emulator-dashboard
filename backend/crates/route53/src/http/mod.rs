//! `/api/v1/route53/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post, put},
};

use crate::Route53UseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct Route53State {
    pub use_cases: Route53UseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    Route53State: FromRef<S>,
{
    Router::new()
        .route("/zones", get(handlers::list_zones))
        .route("/zones/detail", get(handlers::get_zone))
        .route("/test", post(handlers::test_record))
        .route("/records", put(handlers::change_records))
        .route(
            "/health-checks",
            get(handlers::list_health_checks)
                .post(handlers::create_health_check)
                .delete(handlers::delete_health_check),
        )
        .route("/health-checks/detail", get(handlers::get_health_check))
}
