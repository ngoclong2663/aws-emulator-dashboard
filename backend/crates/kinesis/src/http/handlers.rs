use axum::{Json, body::Bytes, extract::State, http::Uri};
use serde_json::{Value, json};
use shared::{error::AppError, zod};

use super::{KinesisState, dto};
use crate::domain::{PutResult, ReadResult, StreamDetails};

type ApiResult<T> = Result<T, AppError>;
type Kinesis = State<KinesisState>;

pub async fn list_streams(State(s): Kinesis) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_streams().await?;
    Ok(Json(json!({ "streams": found })))
}

pub async fn get_stream(State(s): Kinesis, uri: Uri) -> ApiResult<Json<StreamDetails>> {
    let name = dto::stream_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_stream(&name).await?))
}

pub async fn put_record(State(s): Kinesis, body: Bytes) -> ApiResult<Json<PutResult>> {
    let request = dto::put(zod::body(&body).as_ref())?;
    Ok(Json(s.use_cases.put_record(&request).await?))
}

pub async fn read_records(State(s): Kinesis, body: Bytes) -> ApiResult<Json<ReadResult>> {
    let request = dto::read(zod::body(&body).as_ref())?;
    Ok(Json(s.use_cases.read_records(&request).await?))
}

pub async fn update_stream(State(s): Kinesis, body: Bytes) -> ApiResult<Json<Value>> {
    let update = dto::stream_update(zod::body(&body).as_ref())?;
    s.use_cases.update_stream(&update).await?;
    Ok(Json(json!({ "name": update.name })))
}
