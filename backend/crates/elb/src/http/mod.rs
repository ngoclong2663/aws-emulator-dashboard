//! `/api/v1/elb/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{Router, extract::FromRef, routing::get};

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
        .route("/load-balancers", get(handlers::list_load_balancers))
        .route("/load-balancers/detail", get(handlers::get_load_balancer))
        .route("/target-groups", get(handlers::list_target_groups))
        .route("/target-groups/detail", get(handlers::get_target_group))
}
