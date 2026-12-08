//! `/api/v1/athena/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::AthenaUseCases;

pub mod dto;
mod handlers;

#[derive(Clone)]
pub struct AthenaState {
    pub use_cases: AthenaUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    AthenaState: FromRef<S>,
{
    Router::new()
        .route(
            "/queries",
            get(handlers::list_queries).post(handlers::start_query),
        )
        .route("/queries/detail", get(handlers::get_query))
        .route("/queries/stop", post(handlers::stop_query))
        .route(
            "/workgroups",
            get(handlers::list_workgroups)
                .put(handlers::put_workgroup)
                .delete(handlers::delete_workgroup),
        )
        .route(
            "/saved-queries",
            get(handlers::list_saved)
                .put(handlers::put_saved)
                .delete(handlers::delete_saved),
        )
        .route("/partitions/load", post(handlers::load_partitions))
        .route("/results/cleanup", post(handlers::cleanup_results))
}
