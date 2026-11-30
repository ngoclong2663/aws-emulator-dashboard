//! `/api/v1/elb/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post, put},
};

use crate::ElbUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct ElbState {
    pub use_cases: ElbUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    ElbState: FromRef<S>,
{
    Router::new()
        .route(
            "/load-balancers",
            get(handlers::list_load_balancers).post(handlers::create_load_balancer),
        )
        .route(
            "/load-balancers/detail",
            get(handlers::get_load_balancer).delete(handlers::delete_load_balancer),
        )
        .route("/load-balancers/protection", put(handlers::set_protection))
        .route(
            "/listeners",
            post(handlers::create_listener)
                .put(handlers::update_listener)
                .delete(handlers::delete_listener),
        )
        .route(
            "/rules",
            post(handlers::create_rule)
                .put(handlers::update_rule)
                .delete(handlers::delete_rule),
        )
        .route("/rules/priorities", put(handlers::set_order))
        .route(
            "/target-groups",
            get(handlers::list_target_groups).post(handlers::create_target_group),
        )
        .route(
            "/target-groups/detail",
            get(handlers::get_target_group)
                .put(handlers::update_health_check)
                .delete(handlers::delete_target_group),
        )
        .route(
            "/target-groups/targets",
            post(handlers::register_targets).delete(handlers::deregister_targets),
        )
}
