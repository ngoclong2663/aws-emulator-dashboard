use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::json;
use shared::{
    error::AppError,
    extract::{ValidatedJson, ValidatedQuery},
};

use super::{IamState, dto::*};
use crate::domain::{IdentityKind, PolicyScope, rules::validate_policy_arn};

type ApiResult<T> = Result<T, AppError>;

fn check_arns<'a>(arns: impl IntoIterator<Item = &'a String>) -> ApiResult<()> {
    for arn in arns {
        validate_policy_arn(arn).map_err(AppError::validation)?;
    }
    Ok(())
}

/// A policy ARN from the query string.
fn check_arn_query(arn: &str) -> ApiResult<()> {
    validate_policy_arn(arn).map_err(|m| AppError::field("arn", m))
}

fn created(body: serde_json::Value) -> Response {
    (StatusCode::CREATED, Json(body)).into_response()
}

pub async fn list_users(State(iam): State<IamState>) -> ApiResult<Json<serde_json::Value>> {
    let users: Vec<UserDto> = iam
        .use_cases
        .list_users()
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "users": users })))
}

pub async fn create_user(
    State(iam): State<IamState>,
    ValidatedJson(body): ValidatedJson<CreateUserRequest>,
) -> ApiResult<Response> {
    let (name, path) = (body.name.trim(), body.path.trim());
    iam.use_cases
        .create_user(name, if path.is_empty() { "/" } else { path })
        .await?;
    Ok(created(json!({ "name": name })))
}

pub async fn get_user(
    State(iam): State<IamState>,
    Path(name): Path<String>,
) -> ApiResult<Json<UserDetailsDto>> {
    Ok(Json(iam.use_cases.get_user(&name).await?.into()))
}

/// Removes groups, policies and access keys first, then deletes the user.
pub async fn delete_user(
    State(iam): State<IamState>,
    Path(name): Path<String>,
) -> ApiResult<StatusCode> {
    iam.use_cases.delete_user(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn attach_user_policies(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<AttachPoliciesRequest>,
) -> ApiResult<StatusCode> {
    check_arns(&body.policy_arns)?;
    iam.use_cases
        .attach_user_policies(&name, &body.policy_arns)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn detach_user_policy(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<DetachPolicyRequest>,
) -> ApiResult<StatusCode> {
    check_arns([&body.policy_arn])?;
    iam.use_cases
        .detach_user_policy(&name, &body.policy_arn)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Returns the secret once, with `Cache-Control: no-store`. It is never logged.
pub async fn create_access_key(
    State(iam): State<IamState>,
    Path(name): Path<String>,
) -> ApiResult<Response> {
    let key: NewAccessKeyDto = iam.use_cases.create_access_key(&name).await?.into();
    let mut response = (StatusCode::CREATED, Json(key)).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(response)
}

pub async fn update_access_key(
    State(iam): State<IamState>,
    Path((name, key_id)): Path<(String, String)>,
    ValidatedJson(body): ValidatedJson<AccessKeyStatusRequest>,
) -> ApiResult<StatusCode> {
    iam.use_cases
        .update_access_key(&name, &key_id, body.status == KeyStatus::Active)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_access_key(
    State(iam): State<IamState>,
    Path((name, key_id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    iam.use_cases.delete_access_key(&name, &key_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_roles(State(iam): State<IamState>) -> ApiResult<Json<serde_json::Value>> {
    let roles: Vec<RoleDto> = iam
        .use_cases
        .list_roles()
        .await?
        .iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "roles": roles })))
}

pub async fn create_role(
    State(iam): State<IamState>,
    ValidatedJson(body): ValidatedJson<CreateRoleRequest>,
) -> ApiResult<Response> {
    let name = body.name.trim();
    iam.use_cases
        .create_role(name, &body.trust_policy, &body.description)
        .await?;
    Ok(created(json!({ "name": name })))
}

pub async fn get_role(
    State(iam): State<IamState>,
    Path(name): Path<String>,
) -> ApiResult<Json<RoleDetailsDto>> {
    Ok(Json(iam.use_cases.get_role(&name).await?.into()))
}

/// Detaches policies and leaves instance profiles first, then deletes the role.
pub async fn delete_role(
    State(iam): State<IamState>,
    Path(name): Path<String>,
) -> ApiResult<StatusCode> {
    iam.use_cases.delete_role(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn attach_role_policies(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<AttachPoliciesRequest>,
) -> ApiResult<StatusCode> {
    check_arns(&body.policy_arns)?;
    iam.use_cases
        .attach_role_policies(&name, &body.policy_arns)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn detach_role_policy(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<DetachPolicyRequest>,
) -> ApiResult<StatusCode> {
    check_arns([&body.policy_arn])?;
    iam.use_cases
        .detach_role_policy(&name, &body.policy_arn)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_policies(
    State(iam): State<IamState>,
    ValidatedQuery(q): ValidatedQuery<PoliciesQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let scope = match q.scope.as_deref() {
        None | Some("local") => PolicyScope::Local,
        Some("aws") => PolicyScope::Aws,
        Some(_) => return Err(AppError::validation("scope must be local or aws")),
    };
    let policies: Vec<PolicyDto> = iam
        .use_cases
        .list_policies(scope)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "policies": policies })))
}

pub async fn create_policy(
    State(iam): State<IamState>,
    ValidatedJson(body): ValidatedJson<CreatePolicyRequest>,
) -> ApiResult<Response> {
    let arn = iam
        .use_cases
        .create_policy(body.name.trim(), &body.document, &body.description)
        .await?;
    Ok(created(json!({ "arn": arn })))
}

pub async fn get_policy(
    State(iam): State<IamState>,
    ValidatedQuery(q): ValidatedQuery<ArnQuery>,
) -> ApiResult<Json<PolicyDetailsDto>> {
    check_arn_query(&q.arn)?;
    Ok(Json(iam.use_cases.get_policy(&q.arn).await?.into()))
}

/// Detaches the policy everywhere first, then deletes it.
pub async fn delete_policy(
    State(iam): State<IamState>,
    ValidatedQuery(q): ValidatedQuery<ArnQuery>,
) -> ApiResult<StatusCode> {
    check_arn_query(&q.arn)?;
    iam.use_cases.delete_policy(&q.arn).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_groups(State(iam): State<IamState>) -> ApiResult<Json<serde_json::Value>> {
    let groups: Vec<GroupDto> = iam
        .use_cases
        .list_groups()
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "groups": groups })))
}

pub async fn create_group(
    State(iam): State<IamState>,
    ValidatedJson(body): ValidatedJson<CreateGroupRequest>,
) -> ApiResult<Response> {
    let name = body.name.trim();
    iam.use_cases.create_group(name, body.path.trim()).await?;
    Ok(created(json!({ "name": name })))
}

pub async fn get_group(
    State(iam): State<IamState>,
    Path(name): Path<String>,
) -> ApiResult<Json<GroupDetailsDto>> {
    Ok(Json(iam.use_cases.get_group(&name).await?.into()))
}

/// Removes members and policies first, then deletes the group.
pub async fn delete_group(
    State(iam): State<IamState>,
    Path(name): Path<String>,
) -> ApiResult<StatusCode> {
    iam.use_cases.delete_group(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn add_member(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<MemberRequest>,
) -> ApiResult<StatusCode> {
    iam.use_cases
        .add_member(&name, body.user_name.trim())
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_member(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<MemberRequest>,
) -> ApiResult<StatusCode> {
    iam.use_cases
        .remove_member(&name, body.user_name.trim())
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn attach_group_policies(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<AttachPoliciesRequest>,
) -> ApiResult<StatusCode> {
    check_arns(&body.policy_arns)?;
    iam.use_cases
        .attach_group_policies(&name, &body.policy_arns)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn detach_group_policy(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<DetachPolicyRequest>,
) -> ApiResult<StatusCode> {
    check_arns([&body.policy_arn])?;
    iam.use_cases
        .detach_group_policy(&name, &body.policy_arn)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn put_inline(
    iam: IamState,
    kind: IdentityKind,
    name: String,
    body: InlinePolicyRequest,
) -> ApiResult<StatusCode> {
    iam.use_cases
        .put_inline(kind, &name, body.name.trim(), body.document.trim())
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_inline(
    iam: IamState,
    kind: IdentityKind,
    name: String,
    query: InlineQuery,
) -> ApiResult<StatusCode> {
    iam.use_cases
        .delete_inline(kind, &name, &query.policy)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_user_inline(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<InlinePolicyRequest>,
) -> ApiResult<StatusCode> {
    put_inline(iam, IdentityKind::User, name, body).await
}

pub async fn delete_user_inline(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedQuery(q): ValidatedQuery<InlineQuery>,
) -> ApiResult<StatusCode> {
    delete_inline(iam, IdentityKind::User, name, q).await
}

pub async fn put_role_inline(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<InlinePolicyRequest>,
) -> ApiResult<StatusCode> {
    put_inline(iam, IdentityKind::Role, name, body).await
}

pub async fn delete_role_inline(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedQuery(q): ValidatedQuery<InlineQuery>,
) -> ApiResult<StatusCode> {
    delete_inline(iam, IdentityKind::Role, name, q).await
}

pub async fn put_group_inline(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedJson(body): ValidatedJson<InlinePolicyRequest>,
) -> ApiResult<StatusCode> {
    put_inline(iam, IdentityKind::Group, name, body).await
}

pub async fn delete_group_inline(
    State(iam): State<IamState>,
    Path(name): Path<String>,
    ValidatedQuery(q): ValidatedQuery<InlineQuery>,
) -> ApiResult<StatusCode> {
    delete_inline(iam, IdentityKind::Group, name, q).await
}

pub async fn simulate(
    State(iam): State<IamState>,
    ValidatedJson(body): ValidatedJson<SimulateRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let trim =
        |list: Vec<String>| -> Vec<String> { list.iter().map(|s| s.trim().to_owned()).collect() };
    let results: Vec<SimulationDto> = iam
        .use_cases
        .simulate(
            &body.principal_arn,
            &trim(body.actions),
            &trim(body.resources),
        )
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "results": results })))
}

pub async fn list_versions(
    State(iam): State<IamState>,
    ValidatedQuery(q): ValidatedQuery<ArnQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    check_arn_query(&q.arn)?;
    let versions: Vec<PolicyVersionDto> = iam
        .use_cases
        .list_versions(&q.arn)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "versions": versions })))
}

pub async fn create_version(
    State(iam): State<IamState>,
    ValidatedQuery(q): ValidatedQuery<ArnQuery>,
    ValidatedJson(body): ValidatedJson<PolicyVersionRequest>,
) -> ApiResult<Response> {
    check_arn_query(&q.arn)?;
    let id = iam
        .use_cases
        .create_version(&q.arn, body.document.trim())
        .await?;
    Ok(created(json!({ "id": id })))
}

pub async fn set_default_version(
    State(iam): State<IamState>,
    ValidatedQuery(q): ValidatedQuery<ArnQuery>,
    ValidatedJson(body): ValidatedJson<DefaultVersionRequest>,
) -> ApiResult<StatusCode> {
    check_arn_query(&q.arn)?;
    iam.use_cases
        .set_default_version(&q.arn, &body.version_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_version(
    State(iam): State<IamState>,
    ValidatedQuery(q): ValidatedQuery<VersionQuery>,
) -> ApiResult<StatusCode> {
    check_arn_query(&q.arn)?;
    iam.use_cases.delete_version(&q.arn, &q.version_id).await?;
    Ok(StatusCode::NO_CONTENT)
}
