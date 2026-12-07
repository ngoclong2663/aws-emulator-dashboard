use axum::{Json, body::Bytes, extract::State, http::Uri};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::NO_STORE,
    zod::{self, body},
};

use super::{KmsState, dto};
use crate::domain::{DataKey, Decrypted, Deletion, Encrypted, KeyDetails, KeyId, KeyUsers};

type ApiResult<T> = Result<T, AppError>;
type Kms = State<KmsState>;
/// For responses that carry plain text or keys: never stored by the browser or a proxy.
type NoStore<T> = ([(axum::http::HeaderName, &'static str); 1], Json<T>);

pub async fn list_keys(State(s): Kms) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_keys().await?;
    Ok(Json(json!({ "keys": found })))
}

pub async fn get_key(State(s): Kms, uri: Uri) -> ApiResult<Json<KeyDetails>> {
    let id = dto::key_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_key(&id).await?))
}

pub async fn key_users(State(s): Kms, uri: Uri) -> ApiResult<Json<KeyUsers>> {
    let id = dto::key_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.key_users(&id).await?))
}

pub async fn encrypt(State(s): Kms, raw: Bytes) -> ApiResult<NoStore<Encrypted>> {
    let r = dto::encrypt(body(&raw).as_ref())?;
    let out = s
        .use_cases
        .encrypt(&r.key_id, &r.plaintext, &r.context)
        .await?;
    Ok((NO_STORE, Json(out)))
}

pub async fn decrypt(State(s): Kms, raw: Bytes) -> ApiResult<NoStore<Decrypted>> {
    let r = dto::decrypt(body(&raw).as_ref())?;
    let out = s.use_cases.decrypt(&r.ciphertext, &r.context).await?;
    Ok((NO_STORE, Json(out)))
}

pub async fn data_key(State(s): Kms, raw: Bytes) -> ApiResult<NoStore<DataKey>> {
    let r = dto::data_key(body(&raw).as_ref())?;
    let out = s.use_cases.data_key(&r.key_id, &r.spec, &r.context).await?;
    Ok((NO_STORE, Json(out)))
}

pub async fn set_key_state(State(s): Kms, raw: Bytes) -> ApiResult<Json<KeyId>> {
    let (id, enabled) = dto::key_state(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.set_key_state(&id, enabled).await?))
}

pub async fn set_rotation(State(s): Kms, raw: Bytes) -> ApiResult<Json<KeyId>> {
    let (id, enabled, period) = dto::rotation(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.set_rotation(&id, enabled, period).await?))
}

pub async fn rotate_now(State(s): Kms, raw: Bytes) -> ApiResult<Json<KeyId>> {
    let id = dto::rotate(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.rotate_now(&id).await?))
}

pub async fn schedule_deletion(State(s): Kms, raw: Bytes) -> ApiResult<Json<Deletion>> {
    let (id, days) = dto::deletion(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.schedule_deletion(&id, days).await?))
}

pub async fn cancel_deletion(State(s): Kms, uri: Uri) -> ApiResult<Json<KeyId>> {
    let id = dto::key_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.cancel_deletion(&id).await?))
}
