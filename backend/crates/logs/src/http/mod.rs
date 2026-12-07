//! `/api/v1/logs/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post, put},
};

use crate::LogsUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct LogsState {
    pub use_cases: LogsUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    LogsState: FromRef<S>,
{
    Router::new()
        .route("/groups", get(handlers::list_groups))
        .route("/groups/detail", get(handlers::get_group))
        .route("/events", get(handlers::stream_events))
        .route("/search", post(handlers::search))
        .route("/insights", post(handlers::insights))
        .route(
            "/metric-filters",
            put(handlers::put_metric_filter).delete(handlers::delete_metric_filter),
        )
        .route("/retention", put(handlers::set_retention))
}
