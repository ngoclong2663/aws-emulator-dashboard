//! `/api/v1/iam/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, patch, post},
};

use crate::IamUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct IamState {
    pub use_cases: IamUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    IamState: FromRef<S>,
{
    Router::new()
        .route(
            "/users",
            get(handlers::list_users).post(handlers::create_user),
        )
        .route(
            "/users/{name}",
            get(handlers::get_user).delete(handlers::delete_user),
        )
        .route(
            "/users/{name}/policies",
            post(handlers::attach_user_policies).delete(handlers::detach_user_policy),
        )
        .route(
            "/users/{name}/access-keys",
            post(handlers::create_access_key),
        )
        .route(
            "/users/{name}/access-keys/{key_id}",
            patch(handlers::update_access_key).delete(handlers::delete_access_key),
        )
        .route(
            "/roles",
            get(handlers::list_roles).post(handlers::create_role),
        )
        .route(
            "/roles/{name}",
            get(handlers::get_role).delete(handlers::delete_role),
        )
        .route(
            "/roles/{name}/policies",
            post(handlers::attach_role_policies).delete(handlers::detach_role_policy),
        )
        .route(
            "/policies",
            get(handlers::list_policies).post(handlers::create_policy),
        )
        // Policy ARNs contain "/" and ":", so they travel as ?arn=.
        .route(
            "/policies/detail",
            get(handlers::get_policy).delete(handlers::delete_policy),
        )
}
