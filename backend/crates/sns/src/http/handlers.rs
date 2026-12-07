use axum::{
    Json,
    body::Bytes,
    extract::State,
    http::{StatusCode, Uri},
};
use serde_json::{Value, json};
use shared::{error::AppError, zod};

use super::{SnsState, dto};
use crate::domain::{Published, TopicDetails};

type ApiResult<T> = Result<T, AppError>;
type Sns = State<SnsState>;

pub async fn list_topics(State(s): Sns) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_topics().await?;
    Ok(Json(json!({ "topics": found })))
}

pub async fn get_topic(State(s): Sns, uri: Uri) -> ApiResult<Json<TopicDetails>> {
    let arn = dto::topic_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_topic(&arn).await?))
}

pub async fn publish(State(s): Sns, body: Bytes) -> ApiResult<Json<Published>> {
    let message = dto::publish(zod::body(&body).as_ref())?;
    Ok(Json(s.use_cases.publish(&message).await?))
}

pub async fn update_subscription(State(s): Sns, body: Bytes) -> ApiResult<Json<Value>> {
    let update = dto::subscription_update(zod::body(&body).as_ref())?;
    s.use_cases.update_subscription(&update).await?;
    Ok(Json(json!({ "arn": update.arn })))
}

pub async fn unsubscribe(State(s): Sns, uri: Uri) -> ApiResult<StatusCode> {
    let arn = dto::subscription_query(&zod::query_of(&uri)?)?;
    s.use_cases.unsubscribe(&arn).await?;
    Ok(StatusCode::NO_CONTENT)
}
