//! `/api/v1/config/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post, put},
};

use crate::ConfigUseCases;

pub mod dto;
mod handlers;

#[derive(Clone)]
pub struct ConfigState {
    pub use_cases: ConfigUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    ConfigState: FromRef<S>,
{
    Router::new()
        .route("/status", get(handlers::get_status))
        .route("/setup", put(handlers::put_setup))
        .route("/recorder/start", post(handlers::start_recorder))
        .route("/recorder/stop", post(handlers::stop_recorder))
        .route(
            "/rules",
            get(handlers::list_rules)
                .put(handlers::put_rule)
                .delete(handlers::delete_rule),
        )
        .route("/rules/detail", get(handlers::get_rule))
        .route("/rules/evaluate", post(handlers::evaluate_rules))
        .route("/resources", get(handlers::list_resources))
        .route("/resources/detail", get(handlers::get_resource))
}
