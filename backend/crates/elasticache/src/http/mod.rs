//! `/api/v1/elasticache/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{Router, extract::FromRef, routing::get};

use crate::ElastiCacheUseCases;

mod handlers;

#[derive(Clone)]
pub struct ElastiCacheState {
    pub use_cases: ElastiCacheUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    ElastiCacheState: FromRef<S>,
{
    Router::new()
        .route("/caches", get(handlers::list_caches))
        .route("/groups/{id}", get(handlers::get_group))
        .route("/clusters/{id}", get(handlers::get_cluster))
        .route("/serverless/{id}", get(handlers::get_serverless))
        .route("/snapshots", get(handlers::list_snapshots))
        .route("/subnet-groups", get(handlers::list_subnet_groups))
        .route("/parameter-groups", get(handlers::list_parameter_groups))
        .route("/parameter-groups/{name}", get(handlers::list_parameters))
        .route("/users", get(handlers::list_users))
}
