//! `/api/v1/tags/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::TagsUseCases;

mod dto;
mod estimate;
mod handlers;

#[derive(Clone)]
pub struct TagsState {
    pub use_cases: TagsUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    TagsState: FromRef<S>,
{
    Router::new()
        .route("/", get(handlers::list_tags))
        .route("/resources", get(handlers::list_tagged_resources))
        .route("/diagram", get(handlers::tag_diagram))
        .route("/cost", get(handlers::tag_cost))
        .route("/design", get(handlers::tag_design))
}

/// `/api/v1/cost/...`: prices for resources the caller describes (a design).
pub fn cost_router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    TagsState: FromRef<S>,
{
    Router::new().route("/estimate", post(handlers::estimate_cost))
}
