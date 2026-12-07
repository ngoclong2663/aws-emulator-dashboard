//! `/api/v1/cloudwatch/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::CloudWatchUseCases;

pub mod checks;
mod dto;
mod handlers;

#[derive(Clone)]
pub struct CloudWatchState {
    pub use_cases: CloudWatchUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    CloudWatchState: FromRef<S>,
{
    Router::new()
        .route("/metrics", get(handlers::list_metrics))
        .route("/metrics/data", post(handlers::metric_data))
        .route("/metrics/put", post(handlers::put_metric))
        .route(
            "/alarms",
            get(handlers::list_alarms)
                .put(handlers::put_alarm)
                .delete(handlers::delete_alarm),
        )
        .route("/alarms/detail", get(handlers::get_alarm))
        .route("/alarms/state", post(handlers::set_alarm_state))
        .route("/dashboards", get(handlers::list_dashboards))
}
