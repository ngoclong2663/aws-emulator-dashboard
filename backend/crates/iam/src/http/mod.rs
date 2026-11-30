//! `/api/v1/iam/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, patch, post, put},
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
        .route(
            "/groups",
            get(handlers::list_groups).post(handlers::create_group),
        )
        .route(
            "/groups/{name}",
            get(handlers::get_group).delete(handlers::delete_group),
        )
        .route(
            "/groups/{name}/members",
            post(handlers::add_member).delete(handlers::remove_member),
        )
        .route(
            "/groups/{name}/policies",
            post(handlers::attach_group_policies).delete(handlers::detach_group_policy),
        )
        .route(
            "/users/{name}/inline",
            put(handlers::put_user_inline).delete(handlers::delete_user_inline),
        )
        .route(
            "/roles/{name}/inline",
            put(handlers::put_role_inline).delete(handlers::delete_role_inline),
        )
        .route(
            "/groups/{name}/inline",
            put(handlers::put_group_inline).delete(handlers::delete_group_inline),
        )
        .route("/simulate", post(handlers::simulate))
        // Policy ARNs contain "/" and ":", so they travel as ?arn=.
        .route(
            "/policies/versions",
            get(handlers::list_versions)
                .post(handlers::create_version)
                .put(handlers::set_default_version)
                .delete(handlers::delete_version),
        )
        .route(
            "/policies/detail",
            get(handlers::get_policy).delete(handlers::delete_policy),
        )
}
