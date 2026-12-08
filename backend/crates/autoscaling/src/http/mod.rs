//! `/api/v1/autoscaling/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post, put},
};

use crate::AutoScalingUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct AutoScalingState {
    pub use_cases: AutoScalingUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    AutoScalingState: FromRef<S>,
{
    Router::new()
        .route(
            "/groups",
            get(handlers::list_groups)
                .put(handlers::put_group)
                .delete(handlers::delete_group),
        )
        .route("/groups/detail", get(handlers::get_group))
        .route("/groups/capacity", post(handlers::set_capacity))
        .route("/groups/processes", post(handlers::set_processes))
        .route(
            "/groups/refresh",
            post(handlers::start_refresh).delete(handlers::cancel_refresh),
        )
        .route("/instances/health", post(handlers::set_health))
        .route("/instances/terminate", post(handlers::terminate_instance))
        .route("/instances/standby", post(handlers::standby))
        .route(
            "/policies",
            put(handlers::put_policy).delete(handlers::delete_policy),
        )
        .route("/policies/execute", post(handlers::execute_policy))
        .route(
            "/scheduled-actions",
            put(handlers::put_scheduled).delete(handlers::delete_scheduled),
        )
        .route(
            "/lifecycle-hooks",
            put(handlers::put_hook).delete(handlers::delete_hook),
        )
        .route("/lifecycle-hooks/complete", post(handlers::complete_hook))
}
