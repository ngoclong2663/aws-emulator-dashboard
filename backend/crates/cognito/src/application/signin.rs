//! `signin.ts`: signs a user in with the client's password flow, answering a new password
//! challenge when given one. Refusals are answers. Nothing here is stored or logged.

use super::{CognitoUseCases, R};
use crate::{
    domain::{
        Check, SignInInput, SignInResult, Started, check,
        rules::{
            decode_jwt, duration_words, names_of, policy_text, refusal_of, secret_hash, shown,
            signature_problem, token_problem,
        },
    },
    error::{CognitoError, Missing, cognito},
};

fn empty(
    result: &str,
    verdict: String,
    checks: Vec<Check>,
    flow: Option<&str>,
    challenge: Option<&str>,
) -> SignInResult {
    SignInResult {
        result: result.to_owned(),
        verdict,
        checks,
        flow: flow.map(str::to_owned),
        challenge: challenge.map(str::to_owned),
        id_token: None,
        access_token: None,
        has_refresh_token: false,
        expires_in: None,
        id: None,
        access: None,
    }
}

fn some_text(v: Option<&str>) -> Option<&str> {
    v.filter(|s| !s.is_empty())
}

impl CognitoUseCases {
    /// Why a token doesn't verify against the pool's keys, or None when it does.
    async fn signature_of(&self, token: &str, jwks_url: &str) -> Option<String> {
        if let Some(problem) = token_problem(token) {
            return Some(problem);
        }
        let jwks = self.keys.get_json(jwks_url).await;
        signature_problem(token, jwks.as_ref().map_err(String::as_str), jwks_url)
    }

    pub async fn sign_in(&self, b: &SignInInput) -> R<SignInResult> {
        let pool = self.get_pool(&b.pool_id).await?;
        let c = self
            .pools
            .client(&b.pool_id, &b.client_id)
            .await
            .map_err(|e| cognito(e, Missing::Client))?;
        let flows = &c.flows;
        let policy = policy_text(&pool.password_policy);
        let mut checks = Vec::new();
        let has = |f: &str| flows.iter().any(|x| x == f);
        let admin = !has("ALLOW_USER_PASSWORD_AUTH") && has("ALLOW_ADMIN_USER_PASSWORD_AUTH");
        let client_name = c.name.clone().unwrap_or_else(|| "undefined".to_owned());
        if !admin && !has("ALLOW_USER_PASSWORD_AUTH") {
            let name = c.name.clone().unwrap_or_else(|| b.client_id.clone());
            let list = if flows.is_empty() {
                "none".to_owned()
            } else {
                flows.join(", ")
            };
            checks.push(check(
                "Client flows",
                "fail",
                format!("{name} allows neither ALLOW_USER_PASSWORD_AUTH nor ALLOW_ADMIN_USER_PASSWORD_AUTH (it has {list}). Add one to its flows to sign in with a password."),
            ));
            return Ok(empty(
                "refused",
                "The client doesn't allow signing in with a password.".into(),
                checks,
                None,
                None,
            ));
        }
        let flow = if admin {
            "AdminInitiateAuth with ADMIN_USER_PASSWORD_AUTH"
        } else {
            "InitiateAuth with USER_PASSWORD_AUTH"
        };
        checks.push(check(
            "Client flows",
            "pass",
            if admin {
                format!("{client_name} allows ADMIN_USER_PASSWORD_AUTH: the console signs in as an administrator would, with AdminInitiateAuth.")
            } else {
                format!("{client_name} allows USER_PASSWORD_AUTH: the console signs in as an app would, with InitiateAuth.")
            },
        ));
        let hash =
            some_text(c.secret.as_deref()).map(|s| secret_hash(s, &b.username, &b.client_id));
        if hash.is_some() {
            checks.push(check("Client secret", "info", "The client has a secret, so each call carries SECRET_HASH (an HMAC of the username and client ID with the secret). The secret stays on the console's server."));
        }
        let mut params = vec![
            ("USERNAME".to_owned(), b.username.clone()),
            ("PASSWORD".to_owned(), b.password.clone()),
        ];
        if let Some(h) = &hash {
            params.push(("SECRET_HASH".to_owned(), h.clone()));
        }

        let mut started: Started = match self
            .pools
            .initiate(admin, &b.pool_id, &b.client_id, params)
            .await
        {
            Ok(s) => s,
            Err(err) => {
                if err.code() == "ResourceNotFoundException" {
                    return Err(err);
                }
                return Ok(self.refused(err, b, &policy, checks, flow, None));
            }
        };

        if started.challenge.as_deref() == Some("NEW_PASSWORD_REQUIRED") {
            checks.push(check(
                "Password",
                "pass",
                "The temporary password is right.",
            ));
            let Some(new_password) = some_text(b.new_password.as_deref()) else {
                checks.push(check(
                    "New password",
                    "info",
                    format!("Cognito asks for a new password (NEW_PASSWORD_REQUIRED): the user was created with a temporary one. Enter a new password with {policy}, and sign in again."),
                ));
                return Ok(empty(
                    "challenge",
                    format!(
                        "{} must choose a new password before signing in.",
                        b.username
                    ),
                    checks,
                    Some(flow),
                    Some("NEW_PASSWORD_REQUIRED"),
                ));
            };
            let mut responses = vec![
                ("USERNAME".to_owned(), b.username.clone()),
                ("NEW_PASSWORD".to_owned(), new_password.to_owned()),
            ];
            if let Some(h) = &hash {
                responses.push(("SECRET_HASH".to_owned(), h.clone()));
            }
            match self
                .pools
                .respond(
                    admin,
                    &b.pool_id,
                    &b.client_id,
                    started.session.clone(),
                    responses,
                )
                .await
            {
                Ok(s) => {
                    started = s;
                    checks.push(check("New password", "pass", "Cognito accepted the new password (RespondToAuthChallenge): the user is now CONFIRMED, and the temporary password no longer works."));
                }
                Err(err) => {
                    return Ok(self.refused(
                        err,
                        b,
                        &policy,
                        checks,
                        flow,
                        Some("NEW_PASSWORD_REQUIRED"),
                    ));
                }
            }
        }

        let Some(t) = started.tokens.clone() else {
            let name = started
                .challenge
                .clone()
                .unwrap_or_else(|| "an unknown challenge".to_owned());
            checks.push(check(
                "Challenge",
                "info",
                format!("Cognito asks for {name}, which the console doesn't answer (MFA and custom challenges aren't covered)."),
            ));
            return Ok(empty(
                "challenge",
                format!("Cognito asks for {name} before it gives tokens."),
                checks,
                Some(flow),
                started.challenge.as_deref(),
            ));
        };

        if some_text(b.new_password.as_deref()).is_none() {
            checks.push(check(
                "Password",
                "pass",
                "The password is right, and the user is confirmed and enabled.",
            ));
        }
        let id = some_text(t.id_token.as_deref()).and_then(decode_jwt);
        let access = some_text(t.access_token.as_deref()).and_then(decode_jwt);
        let problem = match some_text(t.id_token.as_deref()) {
            Some(token) => self.signature_of(token, &pool.jwks_url).await,
            None => Some("No ID token".to_owned()),
        };
        checks.push(match problem {
            Some(p) => check("Signature", "fail", format!("{p}.")),
            None => {
                let kid = id
                    .as_ref()
                    .and_then(|d| d.header.get("kid"))
                    .filter(|k| !k.is_null())
                    .map_or_else(|| "?".to_owned(), shown);
                check(
                    "Signature",
                    "pass",
                    format!("The ID token is signed with RS256 by key {kid}, and verifies against the pool's keys at {}, as your API would check it.", pool.jwks_url),
                )
            }
        });
        let groups = names_of(id.as_ref().and_then(|d| d.claims.get("cognito:groups")));
        checks.push(check(
            "Groups",
            "info",
            if groups.is_empty() {
                "The user is in no group, so the tokens carry no cognito:groups claim.".to_owned()
            } else {
                format!(
                    "cognito:groups lists {} in both tokens: an API can allow or deny by group.",
                    groups.join(", ")
                )
            },
        ));
        checks.push(check(
            "Issuer",
            "info",
            format!("iss is {} on the emulator; on AWS it is {}. API Gateway's JWT authorizer on the emulator accepts the AWS form.", pool.issuer, pool.aws_issuer),
        ));
        let refresh = some_text(t.refresh_token.as_deref()).is_some();
        let verdict = format!(
            "Signed in as {}: Cognito returned an ID token, an access token{}, valid for {}.",
            b.username,
            if refresh { " and a refresh token" } else { "" },
            duration_words(t.expires_in.unwrap_or(3_600)),
        );
        Ok(SignInResult {
            result: "signed-in".to_owned(),
            verdict,
            checks,
            flow: Some(flow.to_owned()),
            challenge: None,
            id_token: t.id_token.clone(),
            access_token: t.access_token.clone(),
            has_refresh_token: refresh,
            expires_in: t.expires_in,
            id,
            access,
        })
    }

    fn refused(
        &self,
        err: CognitoError,
        b: &SignInInput,
        policy: &str,
        mut checks: Vec<Check>,
        flow: &str,
        challenge: Option<&str>,
    ) -> SignInResult {
        let r = refusal_of(err.code(), &err.message(), &b.username, policy);
        checks.push(check(r.step, "fail", r.text));
        empty("refused", r.verdict, checks, Some(flow), challenge)
    }
}
