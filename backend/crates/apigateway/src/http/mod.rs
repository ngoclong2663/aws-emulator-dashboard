//! `/api/v1/apigateway/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{delete, get, post, put},
};

use crate::ApiGatewayUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct ApiGatewayState {
    pub use_cases: ApiGatewayUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    ApiGatewayState: FromRef<S>,
{
    Router::new()
        .route("/apis", get(handlers::list_apis))
        .route(
            "/http",
            put(handlers::put_http_api).delete(handlers::delete_http_api),
        )
        .route("/http/detail", get(handlers::get_http_api))
        .route(
            "/http/routes",
            put(handlers::put_route).delete(handlers::delete_route),
        )
        .route(
            "/http/integrations",
            put(handlers::put_integration).delete(handlers::delete_integration),
        )
        .route(
            "/http/authorizers",
            put(handlers::put_authorizer).delete(handlers::delete_authorizer),
        )
        .route(
            "/http/stages",
            put(handlers::put_http_stage).delete(handlers::delete_http_stage),
        )
        .route("/rest", delete(handlers::delete_rest_api))
        .route("/rest/detail", get(handlers::get_rest_api))
        .route("/rest/stages", put(handlers::put_rest_stage))
        .route("/request", post(handlers::send_request))
        .route("/deploy", post(handlers::deploy))
        .route("/permission", post(handlers::allow_function))
        .route(
            "/keys",
            get(handlers::list_keys)
                .put(handlers::put_key)
                .delete(handlers::delete_key),
        )
        .route("/keys/value", get(handlers::key_value))
        .route(
            "/usage-plans",
            get(handlers::list_plans)
                .put(handlers::put_plan)
                .delete(handlers::delete_plan),
        )
        .route("/usage-plans/usage", get(handlers::plan_usage))
}
