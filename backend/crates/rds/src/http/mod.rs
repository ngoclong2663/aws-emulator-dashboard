//! `/api/v1/rds/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::RdsUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct RdsState {
    pub use_cases: RdsUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    RdsState: FromRef<S>,
{
    Router::new()
        .route(
            "/databases",
            get(handlers::list_databases).post(handlers::create_database),
        )
        .route(
            "/instances/{id}",
            get(handlers::get_instance)
                .patch(handlers::modify_instance)
                .delete(handlers::delete_instance),
        )
        .route("/instances/{id}/actions", post(handlers::run_action))
        .route("/instances/{id}/log", get(handlers::get_log))
        .route("/clusters/{id}", get(handlers::get_cluster))
        .route(
            "/snapshots",
            get(handlers::list_snapshots)
                .post(handlers::create_snapshot)
                .delete(handlers::delete_snapshot),
        )
        .route("/snapshots/restore", post(handlers::restore_snapshot))
        .route("/options", get(handlers::list_options))
        .route("/subnet-groups", get(handlers::list_subnet_groups))
        .route("/parameter-groups", get(handlers::list_parameter_groups))
        .route("/parameter-groups/{name}", get(handlers::list_parameters))
}
