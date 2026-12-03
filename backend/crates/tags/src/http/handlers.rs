use axum::{Json, extract::State};
use serde_json::{Value, json};
use shared::{error::AppError, extract::ValidatedQuery};

use super::{TagsState, dto::TaggedQuery};

type ApiResult<T> = Result<T, AppError>;

pub async fn list_tags(State(s): State<TagsState>) -> ApiResult<Json<Value>> {
    let tags = s.use_cases.list_tags().await?;
    Ok(Json(json!({ "tags": tags })))
}

pub async fn list_tagged_resources(
    State(s): State<TagsState>,
    ValidatedQuery(q): ValidatedQuery<TaggedQuery>,
) -> ApiResult<Json<Value>> {
    let resources = s
        .use_cases
        .list_tagged_resources(&q.key, q.value.as_deref())
        .await?;
    Ok(Json(json!({ "resources": resources })))
}

pub async fn tag_diagram(
    State(s): State<TagsState>,
    ValidatedQuery(q): ValidatedQuery<TaggedQuery>,
) -> ApiResult<Json<Value>> {
    let diagram = s.use_cases.tag_diagram(&q.key, q.value.as_deref()).await?;
    Ok(Json(json!(diagram)))
}

pub async fn tag_cost(
    State(s): State<TagsState>,
    ValidatedQuery(q): ValidatedQuery<TaggedQuery>,
) -> ApiResult<Json<Value>> {
    let cost = s.use_cases.tag_cost(&q.key, q.value.as_deref()).await?;
    Ok(Json(json!(cost)))
}
