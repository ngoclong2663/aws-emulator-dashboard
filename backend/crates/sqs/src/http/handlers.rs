use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;
use shared::{error::AppError, extract::ValidatedJson};

use super::{SqsState, dto::*};
use crate::domain::{NewQueue, OutgoingMessage, ReceiveOptions};

type ApiResult<T> = Result<T, AppError>;

pub async fn list_queues(State(sqs): State<SqsState>) -> ApiResult<Json<serde_json::Value>> {
    let queues = sqs.use_cases.list_queues().await?;
    let dtos: Vec<QueueSummaryDto> = queues
        .iter()
        .map(|q| QueueSummaryDto::new(q, &queues))
        .collect();
    Ok(Json(json!({ "queues": dtos })))
}

pub async fn create_queue(
    State(sqs): State<SqsState>,
    ValidatedJson(body): ValidatedJson<CreateQueueRequest>,
) -> ApiResult<Response> {
    let name = body.name.trim().to_owned();
    let url = sqs
        .use_cases
        .create_queue(NewQueue {
            name: name.clone(),
            fifo: body.fifo,
            visibility_timeout: body.visibility_timeout,
            retention_seconds: body.retention_seconds,
            delay_seconds: body.delay_seconds,
            content_based_deduplication: body.content_based_deduplication,
            dead_letter_queue: Some(body.dead_letter_queue.trim().to_owned()),
            max_receive_count: body.max_receive_count,
        })
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "name": name, "url": url })),
    )
        .into_response())
}

pub async fn get_queue(
    State(sqs): State<SqsState>,
    Path(name): Path<String>,
) -> ApiResult<Json<QueueDetailsDto>> {
    Ok(Json(sqs.use_cases.get_queue(&name).await?.into()))
}

pub async fn delete_queue(
    State(sqs): State<SqsState>,
    Path(name): Path<String>,
) -> ApiResult<StatusCode> {
    sqs.use_cases.delete_queue(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// AWS (and the emulator) allow one purge per queue every 60 seconds.
pub async fn purge_queue(
    State(sqs): State<SqsState>,
    Path(name): Path<String>,
) -> ApiResult<StatusCode> {
    sqs.use_cases.purge_queue(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn send_message(
    State(sqs): State<SqsState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<SendMessageRequest>,
) -> ApiResult<Response> {
    let sent = sqs
        .use_cases
        .send_message(
            &name,
            OutgoingMessage {
                body: body.body,
                attributes: body.attributes.into_iter().map(Into::into).collect(),
                delay_seconds: Some(body.delay_seconds),
                group_id: Some(body.group_id.trim().to_owned()),
                deduplication_id: Some(body.deduplication_id.trim().to_owned()),
            },
        )
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "messageId": sent.message_id, "sequenceNumber": sent.sequence_number })),
    )
        .into_response())
}

/// Not read-only: received messages are hidden for the visibility timeout and their receive count goes up.
pub async fn receive_messages(
    State(sqs): State<SqsState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<ReceiveRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let options = ReceiveOptions {
        max: body.max,
        visibility_timeout: body.visibility_timeout,
        wait_seconds: body.wait_seconds,
    };
    let messages: Vec<MessageDto> = sqs
        .use_cases
        .receive_messages(&name, options)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "messages": messages })))
}

pub async fn delete_messages(
    State(sqs): State<SqsState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<DeleteMessagesRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let (deleted, failed) = sqs
        .use_cases
        .delete_messages(&name, &body.receipt_handles)
        .await?;
    Ok(Json(json!({ "deleted": deleted, "failed": failed })))
}

/// This queue is a dead-letter queue: move its messages back to their source queues.
pub async fn start_redrive(
    State(sqs): State<SqsState>,
    Path(name): Path<String>,
) -> ApiResult<Response> {
    let handle = sqs.use_cases.start_redrive(&name).await?;
    Ok((StatusCode::ACCEPTED, Json(json!({ "taskHandle": handle }))).into_response())
}

pub async fn redrive_status(
    State(sqs): State<SqsState>,
    Path(name): Path<String>,
) -> ApiResult<Json<serde_json::Value>> {
    let task: Option<MoveTaskDto> = sqs.use_cases.redrive_status(&name).await?.map(Into::into);
    Ok(Json(json!({ "task": task })))
}
