use axum::{Json, extract::State};
use shared::aws::{Health, check_health};

use crate::state::AppState;

/// `GET /api/v1/health`: files present, health endpoint up, STS identity accepted.
pub async fn handler(State(state): State<AppState>) -> Json<Health> {
    Json(check_health(&state.aws).await)
}
