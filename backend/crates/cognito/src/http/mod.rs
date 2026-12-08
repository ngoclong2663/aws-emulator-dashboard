//! `/api/v1/cognito/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post, put},
};

use crate::CognitoUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct CognitoState {
    pub use_cases: CognitoUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    CognitoState: FromRef<S>,
{
    Router::new()
        .route(
            "/user-pools",
            get(handlers::list_pools)
                .put(handlers::put_pool)
                .delete(handlers::delete_pool),
        )
        .route("/user-pools/detail", get(handlers::get_pool))
        .route(
            "/users",
            get(handlers::list_users)
                .put(handlers::put_user)
                .delete(handlers::delete_user),
        )
        .route("/users/action", post(handlers::user_action))
        .route("/sign-in", post(handlers::sign_in))
        .route("/credentials", post(handlers::credentials))
        .route(
            "/identity-pools",
            get(handlers::list_identity_pools)
                .put(handlers::put_identity_pool)
                .delete(handlers::delete_identity_pool),
        )
        .route("/identity-pools/detail", get(handlers::get_identity_pool))
        .route(
            "/clients",
            put(handlers::put_client).delete(handlers::delete_client),
        )
        .route(
            "/groups",
            put(handlers::put_group).delete(handlers::delete_group),
        )
        .route(
            "/domain",
            put(handlers::put_domain).delete(handlers::delete_domain),
        )
        .route(
            "/resource-servers",
            put(handlers::put_resource_server).delete(handlers::delete_resource_server),
        )
        .route("/trigger-permission", post(handlers::allow_trigger))
}
