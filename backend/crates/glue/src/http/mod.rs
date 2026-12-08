//! `/api/v1/glue/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{delete, get, put},
};

use crate::GlueUseCases;

pub mod dto;
mod handlers;

#[derive(Clone)]
pub struct GlueState {
    pub use_cases: GlueUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    GlueState: FromRef<S>,
{
    Router::new()
        .route("/catalog", get(handlers::get_catalog))
        .route(
            "/databases",
            put(handlers::put_database).delete(handlers::delete_database),
        )
        .route("/tables", delete(handlers::delete_table))
        .route("/tables/detail", get(handlers::get_table))
}
