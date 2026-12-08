//! `identity.ts`: identity pools, their roles, and trading an ID token for credentials.

use futures::future::try_join;
use serde_json::Value;

use super::{CognitoUseCases, R, now_ms, pools::tags_of};
use crate::{
    domain::{
        Check, CredentialsInput, CredentialsResult, IdentityPool, IdentityPoolSummary,
        IdentityProvider, IdentityRole, check,
        collate::locale_cmp,
        rules::{
            SUB_VARIABLE, decode_jwt, pool_of_provider, pretty_policy, shown, trust_checks,
            trust_template,
        },
    },
    error::{Missing, cognito},
};
use shared::aws::iso_from_millis;

fn refused(
    verdict: impl Into<String>,
    checks: Vec<Check>,
    identity_id: Option<String>,
) -> CredentialsResult {
    CredentialsResult {
        result: "refused".to_owned(),
        verdict: verdict.into(),
        checks,
        identity_id,
        role_arn: None,
        caller_arn: None,
        access_key_id: None,
        expiration: None,
    }
}

/// A claim, unless it is absent or null (`??`).
fn claim<'a>(claims: &'a Value, key: &str) -> Option<&'a Value> {
    claims.get(key).filter(|v| !v.is_null())
}

/// A claim as a template string shows it: "undefined" when absent.
fn template(v: Option<&Value>) -> String {
    match v {
        None => "undefined".to_owned(),
        Some(v) => shown(v),
    }
}

impl CognitoUseCases {
    pub async fn list_identity_pools(&self) -> R<Vec<IdentityPoolSummary>> {
        let found = self
            .identity
            .pools()
            .await
            .map_err(|e| cognito(e, Missing::IdentityPool))?;
        let mut pools: Vec<IdentityPoolSummary> = found
            .into_iter()
            .map(|(id, name)| IdentityPoolSummary { id, name })
            .collect();
        pools.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(pools)
    }

    async fn role_of(
        &self,
        arn: Option<String>,
        pool: &str,
        kind: &str,
    ) -> R<Option<IdentityRole>> {
        let Some(arn) = arn.filter(|a| !a.is_empty()) else {
            return Ok(None);
        };
        let name = arn.rsplit('/').next().unwrap_or(&arn).to_owned();
        let Some(raw) = self.roles.trust(&name).await? else {
            return Ok(Some(IdentityRole {
                checks: vec![check(
                    "Role",
                    "fail",
                    format!(
                        "The role {name} doesn't exist, so Cognito can't give credentials for it."
                    ),
                )],
                arn,
                name,
                exists: false,
                trust: None,
                sub_variable: vec![],
            }));
        };
        let trust = pretty_policy(&raw);
        let sub_variable = self
            .roles
            .policies(&name)
            .await?
            .into_iter()
            .filter(|(_, doc)| pretty_policy(doc).contains(SUB_VARIABLE))
            .map(|(label, _)| label)
            .collect();
        Ok(Some(IdentityRole {
            checks: trust_checks(&trust, pool, kind, &name),
            arn,
            name,
            exists: true,
            trust: Some(trust),
            sub_variable,
        }))
    }

    pub async fn get_identity_pool(&self, id: &str) -> R<IdentityPool> {
        let missing = |e| cognito(e, Missing::IdentityPool);
        let p = self.identity.pool(id).await.map_err(missing)?;
        let (auth, unauth) = self.identity.roles(id).await.map_err(missing)?;
        let (authenticated, unauthenticated) = try_join(
            self.role_of(auth, id, "authenticated"),
            self.role_of(unauth, id, "unauthenticated"),
        )
        .await?;
        Ok(IdentityPool {
            id: id.to_owned(),
            name: p.name.clone(),
            allow_unauthenticated: p.allow_unauthenticated,
            classic_flow: p.classic_flow.unwrap_or(false),
            providers: p
                .providers
                .iter()
                .map(|(name, client)| {
                    let name = name.clone().unwrap_or_default();
                    IdentityProvider {
                        pool_id: pool_of_provider(&name),
                        provider_name: name,
                        client_id: client.clone().unwrap_or_default(),
                    }
                })
                .collect(),
            authenticated,
            unauthenticated,
            trust_template: trust_template(id),
            tags: tags_of(&p.tags),
        })
    }

    /// Trades a user pool ID token for AWS credentials, as an app would, and asks STS who they
    /// are. Only the access key ID comes back.
    pub async fn get_credentials(&self, b: &CredentialsInput) -> R<CredentialsResult> {
        let pool = self.get_identity_pool(&b.identity_pool_id).await?;
        let mut checks = Vec::new();
        let Some(token) = decode_jwt(&b.id_token) else {
            return Ok(refused(
                "The token isn't a JWT.",
                vec![check(
                    "Token",
                    "fail",
                    "The token can't be decoded: sign in on the user pool's page and use its ID token.",
                )],
                None,
            ));
        };
        let claims = &token.claims;
        if claim(claims, "token_use").and_then(Value::as_str) == Some("access") {
            return Ok(refused(
                "This is an access token: identity pools take the ID token.",
                vec![check(
                    "Token",
                    "fail",
                    "The token is an access token (token_use access). GetId takes the ID token, whose aud is the app client.",
                )],
                None,
            ));
        }
        let iss = claim(claims, "iss").map(shown).unwrap_or_default();
        let user_pool = iss.rsplit('/').next().unwrap_or_default().to_owned();
        let region = user_pool
            .split('_')
            .next()
            .filter(|r| !r.is_empty())
            .unwrap_or(&self.region)
            .to_owned();
        let provider_name = format!("cognito-idp.{region}.amazonaws.com/{user_pool}");
        let exp = claim(claims, "exp").and_then(Value::as_f64);
        let expired = exp.is_some_and(|e| e * 1000.0 < now_ms() as f64);
        let aud = claim(claims, "aud");
        if expired {
            let at = iso_from_millis((exp.unwrap_or(0.0) * 1000.0) as i64);
            checks.push(check(
                "Token",
                "fail",
                format!("The ID token expired at {at}: sign in again."),
            ));
        } else {
            let who = claim(claims, "email")
                .or_else(|| claim(claims, "cognito:username"))
                .map_or_else(|| "a user".to_owned(), shown);
            let aud = aud.map_or_else(|| "?".to_owned(), shown);
            checks.push(check(
                "Token",
                "pass",
                format!("An ID token for {who} of user pool {user_pool}, for app client {aud}."),
            ));
        }
        let provider = pool.providers.iter().find(|p| p.pool_id == user_pool);
        match provider {
            None => {
                let listed = if pool.providers.is_empty() {
                    String::new()
                } else {
                    let ids: Vec<&str> =
                        pool.providers.iter().map(|p| p.pool_id.as_str()).collect();
                    format!(" (it lists {})", ids.join(", "))
                };
                checks.push(check(
                    "Provider",
                    "fail",
                    format!("The identity pool doesn't list user pool {user_pool} as a provider{listed}: add it with the app client."),
                ));
            }
            Some(p)
                if !p.client_id.is_empty()
                    && aud.and_then(Value::as_str) != Some(p.client_id.as_str()) =>
            {
                checks.push(check(
                    "Provider",
                    "info",
                    format!(
                        "The identity pool lists user pool {user_pool} with app client {}, but the token is for {}. AWS refuses this (\"Incorrect token audience\"); the emulator doesn't check it.",
                        p.client_id,
                        template(claims.get("aud"))
                    ),
                ));
            }
            Some(_) => checks.push(check(
                "Provider",
                "pass",
                format!("The identity pool lists user pool {user_pool} with this app client."),
            )),
        }

        let identity_id = match self
            .identity
            .get_id(&b.identity_pool_id, &provider_name, &b.id_token)
            .await
        {
            Ok(id) => {
                checks.push(check(
                    "Identity",
                    "pass",
                    format!("GetId gave identity {id}: the same user always gets the same one."),
                ));
                id
            }
            Err(err) => {
                let message = err.message();
                checks.push(check(
                    "Identity",
                    "fail",
                    format!("GetId refused: {} \"{message}\".", err.code()),
                ));
                let verdict = if provider.is_some() {
                    format!("Cognito refused the token: {message}")
                } else {
                    "The identity pool doesn't trust this user pool.".to_owned()
                };
                return Ok(refused(verdict, checks, None));
            }
        };

        let role = pool.authenticated.as_ref();
        match role {
            None => checks.push(check("Role", "fail", "The identity pool has no authenticated role: Cognito has nothing to give credentials for. Set one.")),
            Some(r) => {
                checks.push(if r.exists {
                    check("Role", "pass", format!("Signed-in users get the authenticated role, {}.", r.name))
                } else {
                    check("Role", "fail", format!("The authenticated role {} doesn't exist.", r.name))
                });
                if r.exists {
                    checks.extend(
                        r.checks
                            .iter()
                            .filter(|c| c.result != "pass" || c.step == "Audience")
                            .cloned(),
                    );
                }
            }
        }

        let creds = match self
            .identity
            .credentials(&identity_id, &provider_name, &b.id_token)
            .await
        {
            Ok(c) => c,
            Err(err) => {
                let message = err.message();
                checks.push(check(
                    "Credentials",
                    "fail",
                    format!(
                        "GetCredentialsForIdentity refused: {} \"{message}\".",
                        err.code()
                    ),
                ));
                let why = match role {
                    None => "The identity pool has no authenticated role.".to_owned(),
                    Some(r) => r
                        .checks
                        .iter()
                        .find(|c| c.result == "fail")
                        .map(|c| c.text.split(", so").next().unwrap_or_default().to_owned())
                        .unwrap_or(message),
                };
                let mut chars = why.chars();
                let first = chars
                    .next()
                    .map(|c| c.to_lowercase().to_string())
                    .unwrap_or_default();
                let rest = chars.as_str();
                let rest = rest.strip_suffix('.').unwrap_or(rest);
                return Ok(refused(
                    format!("No credentials: {first}{rest}."),
                    checks,
                    Some(identity_id),
                ));
            }
        };

        let caller_arn = match self.identity.caller(&creds).await {
            Ok(arn) => {
                checks.push(check(
                    "Caller",
                    "pass",
                    format!(
                        "STS says the credentials are {}: the role's policies decide what they may do.",
                        arn.as_deref().unwrap_or("null")
                    ),
                ));
                arn
            }
            Err(err) => {
                checks.push(check(
                    "Caller",
                    "info",
                    format!(
                        "GetCallerIdentity with the credentials failed: {}.",
                        err.message()
                    ),
                ));
                None
            }
        };
        if let Some(r) = role.filter(|r| !r.sub_variable.is_empty()) {
            let verb = if r.sub_variable.len() == 1 {
                "uses"
            } else {
                "use"
            };
            checks.push(check(
                "Policy variable",
                "info",
                format!(
                    "{} {verb} {SUB_VARIABLE}, which the emulator doesn't replace: statements with it match nothing here. On AWS it becomes the identity ID ({identity_id}).",
                    r.sub_variable.join(", ")
                ),
            ));
        }
        Ok(CredentialsResult {
            result: "granted".to_owned(),
            verdict: format!(
                "Cognito gave temporary credentials for the role {}.",
                role.map_or("?", |r| r.name.as_str())
            ),
            checks,
            identity_id: Some(identity_id),
            role_arn: role.map(|r| r.arn.clone()),
            caller_arn,
            access_key_id: creds.access_key_id.clone(),
            expiration: creds.expiration.clone(),
        })
    }
}
