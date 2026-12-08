use std::time::Duration;

use shared::{aws::now_iso, error::AppError};

use super::{ApiGatewayUseCases, R, now_ms, stage_url};
use crate::{
    domain::{
        Check, CheckResult, Explanation, HttpApi, Reply, RequestInput, RequestResult, RestApi,
        explain::{header, identity_value, jwt_checks, num, plural, success_text, verdict_of},
        rules::{
            ACCOUNT_THROTTLE, FunctionRef, Template, account_of, best_match, claims_of,
            execute_arn, function_of_uri, has_greedy, is_emulator_url, permission_for,
            policy_denies, route_arn_part, split_route_key,
        },
    },
    error::ApiGatewayError,
};

fn is_fail(c: &Check) -> bool {
    c.result == CheckResult::Fail
}

fn authorizer_failed(checks: &[Check]) -> bool {
    checks.iter().any(|c| c.step == "Authorizer" && is_fail(c))
}

fn stopped(status: u16, checks: Vec<Check>, matched: Option<String>) -> Explanation {
    Explanation {
        verdict: verdict_of(status, &checks, ""),
        matched,
        checks,
        log: vec![],
    }
}

fn jwt_failure(message: String) -> ApiGatewayError {
    ApiGatewayError::refused(AppError::internal(std::io::Error::other(message)))
}

impl ApiGatewayUseCases {
    /// Sends a request to an API on the emulator's main port, then explains its answer.
    #[tracing::instrument(skip(self, b), fields(id = %b.id, kind = %b.kind))]
    pub async fn send_request(&self, b: &RequestInput) -> R<RequestResult> {
        let api = if b.kind == "http" {
            Api::Http(Box::new(self.get_http_api(&b.id).await?))
        } else {
            Api::Rest(Box::new(self.get_rest_api(&b.id).await?))
        };
        let base = stage_url(&self.endpoint, &b.id, &b.kind, Some(&b.stage));
        let url = if b.query.is_empty() {
            format!("{base}{}", b.path)
        } else {
            format!("{base}{}?{}", b.path, b.query)
        };
        let started = now_ms();
        let reply = self.invoker.send(&url, b).await?;
        let why = match &api {
            Api::Http(api) => self.explain_http(api, b, &reply, started).await?,
            Api::Rest(api) => self.explain_rest(api, b, &reply, started).await?,
        };
        Ok(RequestResult {
            url,
            status: reply.status,
            headers: reply.headers,
            body: reply.body,
            truncated: reply.truncated,
            ms: reply.ms,
            matched: why.matched,
            checks: why.checks,
            verdict: why.verdict,
            log: why.log,
        })
    }

    /// The function's log lines written since the call started: its error, for a 500.
    async fn log_since(&self, name: &str, since: i64) -> Vec<String> {
        let group = format!("/aws/lambda/{name}");
        let mut lines: Vec<String> = Vec::new();
        // The error lines can land a moment after the call's END and REPORT lines.
        for _ in 0..4 {
            match self.functions.log_messages(&group, since - 1_000).await {
                Ok(messages) => {
                    lines = messages
                        .iter()
                        .map(|m| {
                            m.trim_end_matches(crate::domain::rules::js_space)
                                .to_owned()
                        })
                        .filter(|m| !m.is_empty())
                        .collect();
                }
                Err(_) => return vec![],
            }
            if lines.iter().any(|l| {
                let lower = l.to_lowercase();
                lower.contains("error")
                    || lower.contains("exception")
                    || lower.contains("traceback")
            }) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        let skip = lines.len().saturating_sub(20);
        lines.split_off(skip)
    }

    /// Checks a Lambda function behind a call: it exists, and its policy lets API Gateway call it
    /// for `sources`.
    async fn lambda_check(
        &self,
        step: &str,
        f: &FunctionRef,
        api_id: &str,
        sources: &[String],
        status: u16,
    ) -> R<Check> {
        let (exists, policy) = self.policy_of(&f.name).await?;
        if !exists {
            return Ok(Check::fail(
                step,
                format!(
                    "The function {} doesn't exist, so API Gateway can't call it: it answers 500 Internal Server Error.",
                    f.name
                ),
            ));
        }
        let account = account_of(&f.arn);
        let arns: Vec<String> = sources
            .iter()
            .map(|s| execute_arn(&self.region, &account, api_id, s))
            .collect();
        let Some(sid) = permission_for(policy.as_deref(), &arns) else {
            return Ok(Check::fail(
                step,
                format!(
                    "The function {} has no permission that lets apigateway.amazonaws.com call it for {}, so API Gateway answers 500 Internal Server Error. Allow API Gateway to call it.",
                    f.name,
                    arns.first().map(String::as_str).unwrap_or("undefined")
                ),
            ));
        };
        let result = if status == 500 {
            CheckResult::Info
        } else {
            CheckResult::Pass
        };
        Ok(Check::new(
            step,
            result,
            format!(
                "The function {} lets API Gateway call it ({}).",
                f.name,
                statements(&[sid])
            ),
        ))
    }

    /// An authorizer function's permission. The emulator calls it even without one (measured);
    /// AWS answers 500. None when the permission is there.
    async fn authorizer_access(
        &self,
        f: &FunctionRef,
        api_id: &str,
        authorizer_id: &str,
        status: u16,
    ) -> R<Option<Check>> {
        let c = self
            .lambda_check(
                "Authorizer",
                f,
                api_id,
                &[format!("authorizers/{authorizer_id}")],
                status,
            )
            .await?;
        if !is_fail(&c) {
            return Ok(None);
        }
        if c.text.contains("doesn't exist") {
            return Ok(Some(c));
        }
        Ok(Some(Check::info(
            "Authorizer",
            format!(
                "The authorizer function {} has no permission that lets apigateway.amazonaws.com call it. AWS answers 500 Internal Server Error; the emulator calls the function anyway. Allow API Gateway to call it.",
                f.name
            ),
        )))
    }

    async fn explain_http(
        &self,
        api: &HttpApi,
        b: &RequestInput,
        reply: &Reply,
        started: i64,
    ) -> R<Explanation> {
        let status = reply.status;
        let mut checks: Vec<Check> = Vec::new();
        let Some(stage) = api.stages.iter().find(|s| s.name == b.stage) else {
            let has = if api.stages.is_empty() {
                String::new()
            } else {
                let names: Vec<&str> = api.stages.iter().map(|s| s.name.as_str()).collect();
                format!(" (it has {})", names.join(", "))
            };
            checks.push(Check::fail(
                "Stage",
                format!(
                    "The API has no stage named {}{has}: nothing serves this URL.",
                    b.stage
                ),
            ));
            return Ok(stopped(status, checks, None));
        };
        if !stage.auto_deploy && stage.deployment_id.is_none() {
            checks.push(Check::fail(
                "Stage",
                format!(
                    "The stage {} has no deployment yet, so it serves nothing: 404 Not Found. Deploy the API to it.",
                    b.stage
                ),
            ));
            return Ok(stopped(status, checks, None));
        }
        checks.push(Check::pass(
            "Stage",
            if stage.auto_deploy {
                format!(
                    "The stage {} deploys every change at once (auto deploy).",
                    b.stage
                )
            } else {
                format!(
                    "The stage {} serves its deployment {}.",
                    b.stage,
                    stage.deployment_id.as_deref().unwrap_or_default()
                )
            },
        ));
        if !stage.auto_deploy {
            checks.push(Check::info(
                "Stage",
                "The emulator serves the API's current routes on this stage, even ones added after its deployment. AWS serves only what the deployment holds, until you deploy again.",
            ));
        }

        let origin = header(b, "origin").filter(|o| !o.is_empty());
        let allows = |o: &str| {
            api.cors.as_ref().is_some_and(|c| {
                c.allow_origins.iter().any(|x| x == "*") || c.allow_origins.iter().any(|x| x == o)
            })
        };
        if b.method == "OPTIONS"
            && let Some(o) = origin
            && header(b, "access-control-request-method").is_some_and(|v| !v.is_empty())
            && api.cors.is_some()
        {
            let allowed = allows(o);
            checks.push(Check::new(
                "CORS",
                if allowed { CheckResult::Pass } else { CheckResult::Fail },
                if allowed {
                    format!("A preflight from {o}: API Gateway answers it itself from the API's CORS settings, without calling a route.")
                } else {
                    format!("A preflight from {o}, which the API's CORS settings don't allow: the answer has no access-control-allow-origin, so the browser blocks the call.")
                },
            ));
            return Ok(Explanation {
                verdict: verdict_of(
                    status,
                    &checks,
                    "API Gateway answered the preflight from the API's CORS settings.",
                ),
                matched: Some("CORS preflight".into()),
                checks,
                log: vec![],
            });
        }

        let path = if b.path.is_empty() {
            "/"
        } else {
            b.path.as_str()
        };
        let routes: Vec<(Template, usize)> = api
            .routes
            .iter()
            .enumerate()
            .filter_map(|(i, r)| split_route_key(&r.key).map(|t| (t, i)))
            .collect();
        let templates: Vec<Template> = routes.iter().map(|(t, _)| t.clone()).collect();
        let hit = best_match(&templates, &b.method, path).map(|i| &routes[i]);
        let route = match hit {
            Some((_, i)) => Some(&api.routes[*i]),
            None => api.routes.iter().find(|r| r.key == "$default"),
        };
        let Some(route) = route else {
            checks.push(Check::fail(
                "Route",
                format!(
                    "No route matches {} {path}, and the API has no $default route: 404 Not Found.",
                    b.method
                ),
            ));
            return Ok(stopped(status, checks, None));
        };
        checks.push(Check::pass(
            "Route",
            match hit {
                Some((t, _)) => format!(
                    "{} {path} matches the route {}{}{}. API Gateway picks the most specific route.",
                    b.method,
                    route.key,
                    if t.method == "ANY" { " (ANY takes every method)" } else { "" },
                    if has_greedy(&t.path) {
                        ": a greedy path variable takes the rest of the path"
                    } else {
                        ""
                    }
                ),
                None => format!(
                    "No route matches {} {path}, so the $default route takes it.",
                    b.method
                ),
            },
        ));

        let mut failed_authorizer = false;
        if route.authorization_type == "NONE" {
            checks.push(Check::pass(
                "Authorizer",
                "The route has no authorizer: anyone may call it.",
            ));
        } else if route.authorization_type == "AWS_IAM" {
            checks.push(Check::info(
                "Authorizer",
                "The route needs a request signed with AWS credentials (SigV4). The console doesn't sign requests.",
            ));
        } else {
            match api
                .authorizers
                .iter()
                .find(|x| route.authorizer_id.as_deref() == Some(x.id.as_str()))
            {
                None => checks.push(Check::fail(
                    "Authorizer",
                    format!(
                        "The route names an authorizer ({}) that doesn't exist.",
                        route.authorizer_id.as_deref().unwrap_or("none")
                    ),
                )),
                Some(a) => {
                    let missing: Vec<&str> = a
                        .identity_source
                        .iter()
                        .filter(|s| identity_value(b, s).is_none())
                        .map(String::as_str)
                        .collect();
                    if !missing.is_empty() {
                        checks.push(Check::fail(
                            "Authorizer",
                            format!(
                                "The authorizer {} reads {}, and the request has no {}: 401 Unauthorized.",
                                a.name,
                                a.identity_source.join(", "),
                                missing.join(", ")
                            ),
                        ));
                    } else if a.kind == "JWT" {
                        let token = a
                            .identity_source
                            .first()
                            .and_then(|s| identity_value(b, s))
                            .unwrap_or_default();
                        let claims = claims_of(&token);
                        checks.extend(
                            jwt_checks(
                                claims.as_ref(),
                                a.issuer.as_deref(),
                                &a.audience,
                                &route.scopes,
                                "token",
                                now_ms(),
                            )
                            .map_err(jwt_failure)?,
                        );
                    } else if let Some(name) = &a.function_name {
                        let f = FunctionRef {
                            name: name.clone(),
                            arn: api
                                .functions
                                .iter()
                                .find(|f| &f.name == name)
                                .map(|f| f.arn.clone())
                                .unwrap_or_default(),
                        };
                        let c = self
                            .authorizer_access(&f, &api.summary.id, &a.id, status)
                            .await?;
                        let c_failed = c.as_ref().is_some_and(is_fail);
                        if let Some(c) = c {
                            checks.push(c);
                        }
                        if status == 403 {
                            checks.push(Check::fail(
                                "Authorizer",
                                format!(
                                    "The authorizer function {} said no{}: 403 Forbidden.",
                                    f.name,
                                    if a.simple_responses {
                                        " (isAuthorized: false)"
                                    } else {
                                        ""
                                    }
                                ),
                            ));
                        } else if !c_failed {
                            checks.push(Check::pass(
                                "Authorizer",
                                format!("The authorizer function {} allowed the call.", f.name),
                            ));
                        }
                    }
                    failed_authorizer = authorizer_failed(&checks);
                }
            }
        }

        // The emulator runs the authorizer first, then throttling (measured: 401 before 429).
        let own = stage
            .route_settings
            .iter()
            .find(|s| s.route_key == route.key);
        let where_ = if own.is_some() {
            format!("the route's own setting on {}", b.stage)
        } else if stage.throttle.is_some() {
            format!("the stage {}'s default", b.stage)
        } else {
            "the account's default".into()
        };
        let (rate, burst) = match (own, stage.throttle) {
            (Some(o), _) => (o.rate, o.burst),
            (None, Some(t)) => (t.rate, t.burst),
            (None, None) => ACCOUNT_THROTTLE,
        };
        let limit = format!(
            "The limit ({where_}) is {} requests a second with a burst of {}",
            num(rate),
            num(burst as f64)
        );
        if rate == 0.0 || burst == 0 {
            checks.push(Check::fail(
                "Throttling",
                format!("{limit}, so every call gets 429 Too Many Requests."),
            ));
        } else if status == 429 {
            checks.push(Check::fail(
                "Throttling",
                format!("{limit}, and this call went over it: 429 Too Many Requests."),
            ));
        } else {
            checks.push(Check::pass("Throttling", format!("{limit}.")));
        }

        let mut integration = "";
        let mut log = Vec::new();
        let target = api
            .integrations
            .iter()
            .find(|i| route.integration_id.as_deref() == Some(i.id.as_str()));
        match target {
            None => checks.push(Check::fail(
                "Integration",
                "The route has no integration, so there is nothing to call: 404 Not Found.",
            )),
            Some(_) if failed_authorizer => {}
            Some(t) => {
                if t.kind == "AWS_PROXY" && t.function_name.is_some() {
                    integration = "lambda";
                    if let Some(f) = function_of_uri(t.uri.as_deref()) {
                        let c = self
                            .lambda_check(
                                "Integration",
                                &f,
                                &api.summary.id,
                                &[format!("{}/{}", b.stage, route_arn_part(&route.key))],
                                status,
                            )
                            .await?;
                        let c_failed = is_fail(&c);
                        checks.push(if c_failed {
                            c
                        } else {
                            Check::pass(
                                &c.step,
                                format!(
                                    "Lambda proxy, payload {}. {}",
                                    t.payload_version.as_deref().unwrap_or("2.0"),
                                    c.text
                                ),
                            )
                        });
                        if status >= 500 && !c_failed {
                            log = self.log_since(&f.name, started).await;
                        }
                    }
                } else if t.kind == "HTTP_PROXY"
                    && let Some(uri) = &t.uri
                {
                    integration = "http";
                    if is_emulator_url(uri, &self.endpoint) {
                        checks.push(Check::pass(
                            "Integration",
                            format!("HTTP proxy to {uri}, on the emulator itself: it fetches it and passes the answer on."),
                        ));
                    } else {
                        checks.push(Check::info(
                            "Integration",
                            format!("HTTP proxy to {uri}. The emulator doesn't fetch an outside URL: it answers 307 and sends the caller there. AWS fetches it and passes the answer on."),
                        ));
                    }
                } else {
                    checks.push(Check::info(
                        "Integration",
                        format!(
                            "A {} integration: the console doesn't explain it further.",
                            t.kind
                        ),
                    ));
                }
            }
        }

        if !log.is_empty() {
            checks.push(Check::info(
                "Function",
                "The function's log since the call is below: it says why it failed.",
            ));
        }
        if let Some(o) = origin
            && api.cors.is_some()
        {
            checks.push(if allows(o) {
                Check::pass(
                    "CORS",
                    format!("The origin {o} is allowed: the answer carries access-control-allow-origin."),
                )
            } else {
                Check::info(
                    "CORS",
                    format!("The origin {o} isn't in the API's CORS settings: the answer has no access-control-allow-origin, so a browser wouldn't let the page read it."),
                )
            });
        }
        Ok(Explanation {
            verdict: verdict_of(status, &checks, success_text(status, integration)),
            matched: Some(route.key.clone()),
            checks,
            log,
        })
    }

    async fn key_checks(&self, api: &RestApi, b: &RequestInput, status: u16) -> R<Vec<Check>> {
        let step = "API key";
        let Some(value) = header(b, "x-api-key").filter(|v| !v.is_empty()) else {
            return Ok(vec![Check::fail(
                step,
                "The method needs an API key, and the request has no x-api-key header: 403 Forbidden.",
            )]);
        };
        let keys = self.store.keys(true).await?;
        let Some(key) = keys.iter().find(|k| k.value.as_deref() == Some(value)) else {
            return Ok(vec![Check::fail(
                step,
                "No API key has this value: 403 Forbidden.",
            )]);
        };
        let key_name = key.name.clone().unwrap_or_else(|| "undefined".into());
        if !key.enabled.unwrap_or(false) {
            return Ok(vec![Check::fail(
                step,
                format!("The key {key_name} is disabled: 403 Forbidden."),
            )]);
        }
        let key_id = key.id.clone().unwrap_or_default();
        let Some(plan) = api.plans.iter().find(|p| {
            p.stages.contains(&b.stage)
                && p.keys
                    .iter()
                    .any(|k| key.id.as_deref() == Some(k.id.as_str()))
        }) else {
            return Ok(vec![Check::fail(
                step,
                format!(
                    "The key {key_name} isn't in a usage plan for the stage {}: 403 Forbidden. Add it to one.",
                    b.stage
                ),
            )]);
        };
        let mut out = vec![Check::pass(
            step,
            format!("The key {key_name} is in the usage plan {}.", plan.name),
        )];
        if let Some(quota) = &plan.quota {
            let today = &now_iso()[..10];
            let used: i64 = match self
                .store
                .usage(&plan.id, key.id.as_deref(), today, today)
                .await
            {
                Ok(items) => items
                    .get(&key_id)
                    .map(|days| days.iter().map(|d| d.first().copied().unwrap_or(0)).sum())
                    .unwrap_or(0),
                Err(_) => 0,
            };
            // Usage counts the calls that got through, this one included when it did.
            let over = status == 429 && used >= quota.limit;
            out.push(Check::new(
                "Quota",
                if over {
                    CheckResult::Fail
                } else {
                    CheckResult::Pass
                },
                format!(
                    "The plan allows {} a {}; the key has made {} today{}.",
                    plural(quota.limit as f64, "call"),
                    quota.period.to_lowercase(),
                    num(used as f64),
                    if over {
                        ": it is over the quota, 429 Limit Exceeded"
                    } else {
                        ""
                    }
                ),
            ));
        }
        Ok(out)
    }

    async fn explain_rest(
        &self,
        api: &RestApi,
        b: &RequestInput,
        reply: &Reply,
        started: i64,
    ) -> R<Explanation> {
        let status = reply.status;
        let mut checks: Vec<Check> = Vec::new();
        let Some(stage) = api.stages.iter().find(|s| s.name == b.stage) else {
            let has = if api.stages.is_empty() {
                ": deploy it to one first".to_owned()
            } else {
                let names: Vec<&str> = api.stages.iter().map(|s| s.name.as_str()).collect();
                format!(" (it has {})", names.join(", "))
            };
            checks.push(Check::fail(
                "Stage",
                format!("The API has no stage named {}{has}.", b.stage),
            ));
            return Ok(stopped(status, checks, None));
        };
        checks.push(Check::pass(
            "Stage",
            format!(
                "The stage {} serves the deployment {}.",
                b.stage,
                stage.deployment_id.as_deref().unwrap_or("(none)")
            ),
        ));

        let methods: Vec<(Template, usize, usize)> = api
            .resources
            .iter()
            .enumerate()
            .flat_map(|(ri, r)| {
                r.methods.iter().enumerate().map(move |(mi, m)| {
                    (
                        Template {
                            method: m.method.clone(),
                            path: r.path.clone(),
                        },
                        ri,
                        mi,
                    )
                })
            })
            .collect();
        let templates: Vec<Template> = methods.iter().map(|(t, _, _)| t.clone()).collect();
        let path = if b.path.is_empty() {
            "/"
        } else {
            b.path.as_str()
        };
        let Some(hit) = best_match(&templates, &b.method, path).map(|i| &methods[i]) else {
            checks.push(Check::fail(
                "Method",
                format!(
                    "No resource and method match {} {}: a REST API answers 403 Missing Authentication Token, which means \"no such method\" here, not a missing token.",
                    b.method, b.path
                ),
            ));
            return Ok(stopped(status, checks, None));
        };
        let (t, ri, mi) = hit;
        let key = format!("{} {}", t.method, t.path);
        if !stage.deployed.contains(&key) {
            checks.push(Check::fail(
                "Method",
                format!(
                    "{} {} matches {key}, but the stage's deployment doesn't have it yet: 403 Missing Authentication Token. Deploy the API to {}.",
                    b.method, b.path, b.stage
                ),
            ));
            return Ok(stopped(status, checks, Some(key)));
        }
        checks.push(Check::pass(
            "Method",
            format!(
                "{} {} matches {key}{}, and the stage's deployment has it.",
                b.method,
                b.path,
                if t.method == "ANY" {
                    " (ANY takes every method)"
                } else {
                    ""
                }
            ),
        ));

        let m = &api.resources[*ri].methods[*mi];
        let account = api
            .functions
            .first()
            .map(|f| account_of(&f.arn))
            .unwrap_or_else(|| "000000000000".into());
        let call = format!("{}/{}{}", b.stage, b.method, b.path);
        let arn = execute_arn(&self.region, &account, &api.summary.id, &call);
        if let Some(policy) = api.policy.as_deref() {
            let (denied, conditional) = policy_denies(Some(policy), &arn, &call);
            if !denied.is_empty() {
                checks.push(Check::fail(
                    "Resource policy",
                    format!(
                        "The API's resource policy denies execute-api:Invoke for this call ({}): 403 Forbidden.",
                        statements(&denied)
                    ),
                ));
            } else {
                checks.push(Check::info(
                    "Resource policy",
                    if conditional {
                        "The API has a resource policy with conditions the console doesn't evaluate."
                    } else {
                        "The API's resource policy doesn't deny this call."
                    },
                ));
            }
        }

        // The stage serves its deployment: whether it needs a key there, not in the method's
        // current settings.
        let key_needed = stage.key_required.contains(&key);
        if key_needed != m.api_key_required {
            checks.push(Check::info(
                "API key",
                format!(
                    "The method {} an API key, but the stage's deployment {}: deploy the API to {} to change that.",
                    if m.api_key_required { "now needs" } else { "no longer needs" },
                    if key_needed { "still needs one" } else { "doesn't yet" },
                    b.stage
                ),
            ));
        }
        if key_needed {
            checks.extend(self.key_checks(api, b, status).await?);
        }

        let own_a = format!("{}/{}", t.path, t.method);
        let own_b = format!(
            "{}/{}",
            t.path.strip_prefix('/').unwrap_or(&t.path),
            t.method
        );
        let own = stage
            .method_settings
            .iter()
            .find(|s| s.path == own_a || s.path == own_b);
        let all = stage.method_settings.iter().find(|s| s.path == "*/*");
        let plan = if key_needed {
            api.plans
                .iter()
                .find(|p| p.stages.contains(&b.stage) && p.throttle.is_some())
        } else {
            None
        };
        let where_ = if own.is_some() {
            format!("the method's setting on {}", b.stage)
        } else if all.is_some() {
            format!("the stage {}'s setting for every method", b.stage)
        } else if let Some(p) = plan {
            format!("the usage plan {}", p.name)
        } else {
            "the account's default".into()
        };
        let setting = own.or(all);
        let (rate, burst) = match (setting, plan.and_then(|p| p.throttle)) {
            (Some(s), _) => (s.rate, s.burst),
            (None, Some(t)) => (t.rate, t.burst),
            (None, None) => ACCOUNT_THROTTLE,
        };
        let quota_failed = checks.iter().any(|c| c.step == "Quota" && is_fail(c));
        let limit = format!(
            "The limit ({where_}) is {} requests a second with a burst of {}",
            num(rate),
            num(burst as f64)
        );
        if (rate == 0.0 || burst == 0) && setting.is_some() {
            checks.push(Check::info(
                "Throttling",
                format!("{limit}. The emulator doesn't throttle a REST API's method when its rate or burst is 0."),
            ));
        } else if rate == 0.0 || burst == 0 {
            checks.push(Check::fail(
                "Throttling",
                format!("{limit}, so every call gets 429 Too Many Requests."),
            ));
        } else if status == 429 && !quota_failed {
            checks.push(Check::fail(
                "Throttling",
                format!("{limit}, and this call went over it (or over a usage plan's quota): 429."),
            ));
        } else {
            checks.push(Check::pass("Throttling", format!("{limit}.")));
        }

        let mut failed_authorizer = false;
        if m.authorization_type == "NONE" {
            checks.push(Check::pass(
                "Authorizer",
                "The method has no authorizer: anyone may call it.",
            ));
        } else if m.authorization_type == "AWS_IAM" {
            checks.push(Check::info(
                "Authorizer",
                "The method needs a request signed with AWS credentials (SigV4). The console doesn't sign requests.",
            ));
        } else {
            match api
                .authorizers
                .iter()
                .find(|x| m.authorizer_id.as_deref() == Some(x.id.as_str()))
            {
                None => checks.push(Check::fail(
                    "Authorizer",
                    "The method names an authorizer that doesn't exist.",
                )),
                Some(a) => {
                    let sources: Vec<String> = a
                        .identity_source
                        .as_deref()
                        .unwrap_or("method.request.header.Authorization")
                        .split(',')
                        .map(|s| s.trim_matches(crate::domain::rules::js_space).to_owned())
                        .collect();
                    let missing: Vec<&str> = sources
                        .iter()
                        .filter(|s| identity_value(b, s).is_none())
                        .map(String::as_str)
                        .collect();
                    if !missing.is_empty() {
                        checks.push(Check::fail(
                            "Authorizer",
                            format!(
                                "The authorizer {} reads {}, and the request has no {}: 401 Unauthorized.",
                                a.name,
                                sources.join(", "),
                                missing.join(", ")
                            ),
                        ));
                    } else if a.kind == "COGNITO_USER_POOLS" {
                        let token = identity_value(b, &sources[0]).unwrap_or_default();
                        let claims = claims_of(&token);
                        let pools: Vec<String> = a
                            .provider_arns
                            .iter()
                            .map(|p| p.rsplit('/').next().unwrap_or_default().to_owned())
                            .collect();
                        let iss = claims
                            .as_ref()
                            .and_then(|c| c.get("iss"))
                            .and_then(|v| v.as_str())
                            .unwrap_or_default();
                        if claims.is_none() {
                            checks.push(Check::fail(
                                "Authorizer",
                                "The Authorization header isn't a JWT: 401 Unauthorized.",
                            ));
                        } else if !pools.iter().any(|p| iss.ends_with(&format!("/{p}"))) {
                            checks.push(Check::fail(
                                "Authorizer",
                                format!(
                                    "The token comes from {}, not from the user pool {}: 401 Unauthorized.",
                                    if iss.is_empty() { "no issuer" } else { iss },
                                    pools.join(", ")
                                ),
                            ));
                        } else {
                            checks.push(Check::pass(
                                "Authorizer",
                                format!("The token comes from the user pool {}.", pools.join(", ")),
                            ));
                        }
                    } else if let Some(name) = &a.function_name {
                        let f = FunctionRef {
                            name: name.clone(),
                            arn: api
                                .functions
                                .iter()
                                .find(|f| &f.name == name)
                                .map(|f| f.arn.clone())
                                .unwrap_or_default(),
                        };
                        let c = self
                            .authorizer_access(&f, &api.summary.id, &a.id, status)
                            .await?;
                        let c_failed = c.as_ref().is_some_and(is_fail);
                        if let Some(c) = c {
                            checks.push(c);
                        }
                        if c_failed {
                            // The function is missing: nothing more to say.
                        } else if status == 403 {
                            checks.push(Check::fail(
                                "Authorizer",
                                format!("The authorizer function {} returned a policy that denies the call: 403 Forbidden.", f.name),
                            ));
                        } else if status == 401 {
                            checks.push(Check::fail(
                                "Authorizer",
                                format!("The authorizer function {} refused the token: 401 Unauthorized.", f.name),
                            ));
                        } else {
                            checks.push(Check::pass(
                                "Authorizer",
                                format!("The authorizer function {} allowed the call.", f.name),
                            ));
                        }
                    }
                    failed_authorizer = authorizer_failed(&checks);
                }
            }
        }

        let mut integration = "";
        let mut log = Vec::new();
        match &m.integration {
            None => checks.push(Check::fail(
                "Integration",
                "The method has no integration: API Gateway answers 500.",
            )),
            Some(_) if failed_authorizer => {}
            Some(i) => {
                if matches!(i.kind.as_str(), "AWS_PROXY" | "AWS") && i.function_name.is_some() {
                    integration = "lambda";
                    if let Some(f) = function_of_uri(i.uri.as_deref()) {
                        let sources = [
                            format!("{}/{}{}", b.stage, b.method, b.path),
                            format!("{}/{}{}", b.stage, t.method, t.path),
                        ];
                        let c = self
                            .lambda_check("Integration", &f, &api.summary.id, &sources, status)
                            .await?;
                        let c_failed = is_fail(&c);
                        checks.push(if c_failed {
                            c
                        } else {
                            let kind = if i.kind == "AWS_PROXY" {
                                "Lambda proxy"
                            } else {
                                "Lambda, with mapping templates"
                            };
                            Check::pass(&c.step, format!("{kind}. {}", c.text))
                        });
                        if status >= 500 && !c_failed {
                            log = self.log_since(&f.name, started).await;
                        }
                    }
                } else if i.kind == "MOCK" {
                    integration = "mock";
                    checks.push(Check::pass(
                        "Integration",
                        "A mock integration: API Gateway answers from the method's mapping template, without calling anything.",
                    ));
                } else {
                    checks.push(Check::info(
                        "Integration",
                        format!(
                            "A {} integration to {}: the console doesn't explain it further.",
                            i.kind,
                            i.uri.as_deref().unwrap_or("(no URI)")
                        ),
                    ));
                }
            }
        }
        if !log.is_empty() {
            checks.push(Check::info(
                "Function",
                "The function's log since the call is below: it says why it failed.",
            ));
        }
        Ok(Explanation {
            verdict: verdict_of(status, &checks, success_text(status, integration)),
            matched: Some(key),
            checks,
            log,
        })
    }
}

enum Api {
    Http(Box<HttpApi>),
    Rest(Box<RestApi>),
}

/// How the checks name policy statements: by Sid, or as one without a Sid.
fn statements<S: AsRef<str>>(sids: &[S]) -> String {
    sids.iter()
        .map(|s| match s.as_ref() {
            "(no Sid)" => "a statement without a Sid".to_owned(),
            s => format!("statement {s}"),
        })
        .collect::<Vec<_>>()
        .join(", ")
}

#[cfg(test)]
mod tests {
    use super::statements;

    #[test]
    fn names_statements_as_the_checks_do() {
        assert_eq!(statements(&["rest"]), "statement rest");
        assert_eq!(
            statements(&["(no Sid)", "a"]),
            "a statement without a Sid, statement a"
        );
    }
}
