use std::collections::BTreeMap;

use async_trait::async_trait;
use aws_sdk_cloudwatchlogs::types::OrderBy;
use aws_sdk_lambda::{
    primitives::Blob,
    types::{Environment, FunctionCode, LogType, Runtime},
};
use shared::aws::{AwsClients, aws_failure, iso_from_millis};

use crate::{
    domain::{
        Code, FunctionSummary, FunctionUrl, InvokeResult, LogEvent, Mapping, NewFunction,
        RawFunction, rules,
    },
    error::LambdaError,
    ports::out::FunctionStore,
};

type R<T> = Result<T, LambdaError>;

/// [`FunctionStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsFunctionStore {
    aws: AwsClients,
}

impl AwsFunctionStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn text(value: Option<&str>) -> Option<String> {
    value.filter(|v| !v.is_empty()).map(str::to_owned)
}

/// The same fields from `FunctionConfiguration` and from the outputs that repeat it.
macro_rules! summary {
    ($c:expr) => {{
        let c = $c;
        let runtime = c.runtime().map(|r| r.as_str().to_owned());
        FunctionSummary {
            name: c.function_name().unwrap_or_default().to_owned(),
            arn: c.function_arn().unwrap_or_default().to_owned(),
            runnable: rules::runnable(runtime.as_deref()),
            runtime,
            handler: text(c.handler()),
            memory_mb: c.memory_size().unwrap_or(128),
            timeout_seconds: c.timeout().unwrap_or(3),
            code_size: c.code_size(),
            last_modified: text(c.last_modified()),
            description: text(c.description()),
            package_type: c
                .package_type()
                .map(|p| p.as_str().to_owned())
                .unwrap_or_else(|| "Zip".into()),
        }
    }};
}

/// Every page of a Lambda list, which pages with a marker.
macro_rules! marker_pages {
    ($request:expr, $items:ident) => {{
        let request = $request;
        let mut all = Vec::new();
        let mut marker: Option<String> = None;
        loop {
            let out = request
                .clone()
                .set_marker(marker)
                .send()
                .await
                .map_err(aws_failure)?;
            all.extend(out.$items().iter().cloned());
            marker = out.next_marker().map(str::to_owned);
            if marker.is_none() {
                break all;
            }
        }
    }};
}

fn function_code(code: Code) -> FunctionCode {
    match code {
        Code::Zip(bytes) => FunctionCode::builder().zip_file(Blob::new(bytes)).build(),
        Code::S3 { bucket, key } => FunctionCode::builder()
            .s3_bucket(bucket)
            .s3_key(key)
            .build(),
    }
}

#[async_trait]
impl FunctionStore for AwsFunctionStore {
    async fn functions(&self) -> R<Vec<FunctionSummary>> {
        let aws = self.aws.get().await?;
        let all = marker_pages!(aws.lambda.list_functions(), functions);
        Ok(all.iter().map(|c| summary!(c)).collect())
    }

    async fn function(&self, name: &str) -> R<RawFunction> {
        let aws = self.aws.get().await?;
        let call = aws.lambda.get_function_configuration().function_name(name);
        let c = call.send().await.map_err(aws_failure)?;
        let environment = c
            .environment()
            .and_then(|e| e.variables())
            .map(|v| v.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
            .unwrap_or_default();
        Ok(RawFunction {
            summary: summary!(&c),
            role: text(c.role()),
            state: c.state().map(|s| s.as_str().to_owned()),
            state_reason: text(c.state_reason()),
            last_update_status: c.last_update_status().map(|s| s.as_str().to_owned()),
            environment,
            log_group: c
                .logging_config()
                .and_then(|l| text(l.log_group()))
                .unwrap_or_else(|| format!("/aws/lambda/{name}")),
            architectures: c
                .architectures()
                .iter()
                .map(|a| a.as_str().to_owned())
                .collect(),
        })
    }

    async fn environment(&self, name: &str) -> R<BTreeMap<String, String>> {
        Ok(self.function(name).await?.environment)
    }

    async fn mappings(&self, function: Option<&str>, source: Option<&str>) -> R<Vec<Mapping>> {
        let aws = self.aws.get().await?;
        let call = aws
            .lambda
            .list_event_source_mappings()
            .set_function_name(function.map(str::to_owned))
            .set_event_source_arn(source.map(str::to_owned));
        let all = marker_pages!(call, event_source_mappings);
        Ok(all
            .iter()
            .map(|m| Mapping {
                uuid: m.uuid().unwrap_or_default().to_owned(),
                source_arn: text(m.event_source_arn()),
                function_arn: text(m.function_arn()),
                state: text(m.state()),
                batch_size: m.batch_size(),
                last_result: text(m.last_processing_result()),
            })
            .collect())
    }

    async fn policy(&self, name: &str) -> R<Option<String>> {
        let aws = self.aws.get().await?;
        match aws.lambda.get_policy().function_name(name).send().await {
            Ok(out) => Ok(text(out.policy())),
            Err(e) => {
                let failure = aws_failure(e);
                if failure.code.as_deref() != Some("ResourceNotFoundException") {
                    return Err(failure.into());
                }
                // The function exists (it was read first), so it has no policy.
                Ok(None)
            }
        }
    }

    async fn urls(&self, name: &str) -> R<Vec<FunctionUrl>> {
        let aws = self.aws.get().await?;
        let call = aws.lambda.list_function_url_configs().function_name(name);
        let all = marker_pages!(call, function_url_configs);
        Ok(all
            .iter()
            .map(|u| FunctionUrl {
                url: u.function_url().to_owned(),
                auth_type: u.auth_type().as_str().to_owned(),
            })
            .collect())
    }

    async fn buses(&self) -> R<Vec<String>> {
        let aws = self.aws.get().await?;
        let mut names = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let call = aws.eventbridge.list_event_buses().set_next_token(token);
            let out = call.send().await.map_err(aws_failure)?;
            names.extend(out.event_buses().iter().filter_map(|b| text(b.name())));
            token = out.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(names);
            }
        }
    }

    async fn rules_targeting(&self, bus: &str, arn: &str) -> R<Vec<String>> {
        let aws = self.aws.get().await?;
        let mut names = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let call = aws
                .eventbridge
                .list_rule_names_by_target()
                .target_arn(arn)
                .event_bus_name(bus)
                .set_next_token(token);
            let out = call.send().await.map_err(aws_failure)?;
            names.extend(out.rule_names().iter().cloned());
            token = out.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(names);
            }
        }
    }

    async fn log(&self, group: &str) -> R<Option<Vec<LogEvent>>> {
        let aws = self.aws.get().await?;
        let call = aws
            .logs
            .describe_log_streams()
            .log_group_name(group)
            .order_by(OrderBy::LastEventTime)
            .descending(true)
            .limit(1);
        let streams = match call.send().await.map_err(aws_failure) {
            Ok(out) => out,
            Err(f) if f.code.as_deref() == Some("ResourceNotFoundException") => return Ok(None),
            Err(f) => return Err(LambdaError::Aws(f)),
        };
        let Some(stream) = streams
            .log_streams()
            .first()
            .and_then(|s| s.log_stream_name())
        else {
            return Ok(Some(vec![]));
        };
        let call = aws
            .logs
            .get_log_events()
            .log_group_name(group)
            .log_stream_name(stream)
            .start_from_head(false)
            .limit(100);
        let out = call
            .send()
            .await
            .map_err(|e| LambdaError::Aws(aws_failure(e)))?;
        Ok(Some(
            out.events()
                .iter()
                .map(|e| LogEvent {
                    time: iso_from_millis(e.timestamp().unwrap_or_default()),
                    message: e.message().unwrap_or_default().trim_end().to_owned(),
                })
                .collect(),
        ))
    }

    async fn role_trust(&self, role_name: &str) -> R<Option<String>> {
        let aws = self.aws.get().await?;
        match aws.iam.get_role().role_name(role_name).send().await {
            Ok(out) => Ok(Some(
                out.role()
                    .and_then(|r| r.assume_role_policy_document())
                    .unwrap_or_default()
                    .to_owned(),
            )),
            Err(e) => {
                let failure = aws_failure(e);
                match failure.code.as_deref() {
                    Some("NoSuchEntity") => Ok(None),
                    _ => Err(LambdaError::Aws(failure)),
                }
            }
        }
    }

    async fn object_size(&self, bucket: &str, key: &str) -> R<Option<i64>> {
        let aws = self.aws.get().await?;
        match aws.s3.head_object().bucket(bucket).key(key).send().await {
            Ok(out) => Ok(Some(out.content_length().unwrap_or_default())),
            Err(e) => {
                let failure = aws_failure(e);
                let missing = matches!(
                    failure.code.as_deref(),
                    Some("NotFound" | "NoSuchKey" | "NoSuchBucket")
                ) || failure.status == Some(404);
                if missing {
                    Ok(None)
                } else {
                    Err(LambdaError::Aws(failure))
                }
            }
        }
    }

    async fn object_tail(&self, bucket: &str, key: &str, bytes: i64) -> R<Vec<u8>> {
        let aws = self.aws.get().await?;
        let call = aws
            .s3
            .get_object()
            .bucket(bucket)
            .key(key)
            .range(format!("bytes=-{bytes}"));
        let out = call
            .send()
            .await
            .map_err(|e| LambdaError::Aws(aws_failure(e)))?;
        let body =
            out.body.collect().await.map_err(|e| {
                LambdaError::InvalidZip(format!("The zip in S3 couldn't be read: {e}"))
            })?;
        Ok(body.into_bytes().to_vec())
    }

    async fn create(&self, f: &NewFunction, code: Code) -> R<FunctionSummary> {
        let aws = self.aws.get().await?;
        let environment = Environment::builder()
            .set_variables(Some(f.environment.clone().into_iter().collect()))
            .build();
        let call = aws
            .lambda
            .create_function()
            .function_name(&f.name)
            .runtime(Runtime::from(f.runtime.as_str()))
            .handler(&f.handler)
            .role(&f.role)
            .memory_size(f.memory_mb)
            .timeout(f.timeout_seconds)
            .description(&f.description)
            .set_environment((!f.environment.is_empty()).then_some(environment))
            .code(function_code(code));
        let out = call.send().await.map_err(aws_failure)?;
        Ok(summary!(&out))
    }

    async fn update_code(&self, name: &str, code: Code) -> R<FunctionSummary> {
        let aws = self.aws.get().await?;
        let call = aws.lambda.update_function_code().function_name(name);
        let call = match code {
            Code::Zip(bytes) => call.zip_file(Blob::new(bytes)),
            Code::S3 { bucket, key } => call.s3_bucket(bucket).s3_key(key),
        };
        let out = call.send().await.map_err(aws_failure)?;
        Ok(summary!(&out))
    }

    async fn invoke(&self, name: &str, payload: Vec<u8>) -> R<InvokeResult> {
        let aws = self.aws.get().await?;
        let call = aws
            .lambda
            .invoke()
            .function_name(name)
            .payload(Blob::new(payload))
            .log_type(LogType::Tail);
        let out = call.send().await.map_err(aws_failure)?;
        let log = out
            .log_result()
            .and_then(|l| aws_smithy_types::base64::decode(l).ok())
            .map(|b| String::from_utf8_lossy(&b).into_owned());
        Ok(InvokeResult {
            status_code: out.status_code(),
            function_error: text(out.function_error()),
            payload: out
                .payload()
                .map(|p| String::from_utf8_lossy(p.as_ref()).into_owned())
                .unwrap_or_default(),
            log,
        })
    }

    async fn delete(&self, name: &str) -> R<()> {
        let aws = self.aws.get().await?;
        let call = aws.lambda.delete_function().function_name(name);
        call.send().await.map_err(aws_failure)?;
        Ok(())
    }
}
