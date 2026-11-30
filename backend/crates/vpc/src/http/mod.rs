//! `/api/v1/vpc/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{delete, get, post, put},
};

use crate::VpcUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct VpcState {
    pub use_cases: VpcUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    VpcState: FromRef<S>,
{
    Router::new()
        .route("/vpcs", get(handlers::list_vpcs).post(handlers::create_vpc))
        .route("/vpcs/{id}", get(handlers::get_topology))
        .route("/vpcs/{id}/delete-next", post(handlers::delete_next))
        .route("/vpcs/{id}/subnets", post(handlers::create_subnet))
        .route(
            "/vpcs/{id}/route-tables",
            post(handlers::create_route_table),
        )
        .route(
            "/vpcs/{id}/internet-gateway",
            post(handlers::create_internet_gateway),
        )
        .route("/vpcs/{id}/security-groups", post(handlers::create_group))
        .route("/subnets/{id}", delete(handlers::delete_subnet))
        .route("/subnets/{id}/route-table", put(handlers::set_route_table))
        .route("/route-tables/{id}", delete(handlers::delete_route_table))
        .route(
            "/route-tables/{id}/routes",
            post(handlers::create_route).delete(handlers::delete_route),
        )
        .route("/security-groups/{id}", delete(handlers::delete_group))
        .route("/security-groups/{id}/rules", post(handlers::create_rule))
        .route(
            "/security-groups/{id}/rules/{rule_id}",
            delete(handlers::delete_rule),
        )
        .route("/availability-zones", get(handlers::list_zones))
}
