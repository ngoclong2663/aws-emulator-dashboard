//! `/api/v1/backup/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{delete, get, post, put},
};

use crate::BackupUseCases;

pub mod dto;
mod handlers;

#[derive(Clone)]
pub struct BackupState {
    pub use_cases: BackupUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    BackupState: FromRef<S>,
{
    Router::new()
        .route("/resources", get(handlers::list_resources))
        .route(
            "/vaults",
            get(handlers::list_vaults)
                .put(handlers::put_vault)
                .delete(handlers::delete_vault),
        )
        .route("/vaults/detail", get(handlers::get_vault))
        .route("/vaults/lock", post(handlers::lock_vault))
        .route("/recovery-points", delete(handlers::delete_recovery_point))
        .route(
            "/plans",
            get(handlers::list_plans)
                .put(handlers::put_plan)
                .delete(handlers::delete_plan),
        )
        .route("/plans/detail", get(handlers::get_plan))
        .route(
            "/selections",
            put(handlers::put_selection).delete(handlers::delete_selection),
        )
        .route(
            "/jobs",
            get(handlers::list_jobs).post(handlers::start_backup),
        )
        .route("/jobs/detail", get(handlers::get_job))
        .route("/restores", post(handlers::start_restore))
        .route("/copies", post(handlers::start_copy))
}
