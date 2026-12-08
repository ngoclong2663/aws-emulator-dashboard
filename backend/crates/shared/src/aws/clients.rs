use std::{
    sync::Arc,
    time::{Duration, SystemTime},
};

use aws_config::{BehaviorVersion, Region, retry::RetryConfig, timeout::TimeoutConfig};
use aws_credential_types::Credentials;
use aws_smithy_http_client::{
    Builder as HttpClientBuilder,
    tls::{self, TlsContext, TrustStore, rustls_provider::CryptoMode},
};
use aws_smithy_runtime_api::{
    box_error::BoxError,
    client::{
        endpoint::EndpointPrefix,
        interceptors::{Intercept, context::BeforeTransmitInterceptorContextMut},
        runtime_components::RuntimeComponents,
    },
};
use aws_smithy_types::config_bag::ConfigBag;
use tokio::sync::RwLock;

use super::emulator::{EmulatorFilesError, EmulatorSettings};

/// SDK clients for the current emulator run. Cheap to clone.
#[derive(Clone)]
pub struct Clients {
    pub s3: aws_sdk_s3::Client,
    pub dynamodb: aws_sdk_dynamodb::Client,
    pub iam: aws_sdk_iam::Client,
    pub sts: aws_sdk_sts::Client,
    pub sqs: aws_sdk_sqs::Client,
    pub ssm: aws_sdk_ssm::Client,
    pub secrets: aws_sdk_secretsmanager::Client,
    pub ec2: aws_sdk_ec2::Client,
    pub elb: aws_sdk_elasticloadbalancingv2::Client,
    pub rds: aws_sdk_rds::Client,
    pub efs: aws_sdk_efs::Client,
    pub elasticache: aws_sdk_elasticache::Client,
    pub eventbridge: aws_sdk_eventbridge::Client,
    pub scheduler: aws_sdk_scheduler::Client,
    pub cloudwatch: aws_sdk_cloudwatch::Client,
    pub lambda: aws_sdk_lambda::Client,
    pub logs: aws_sdk_cloudwatchlogs::Client,
    pub tagging: aws_sdk_resourcegroupstagging::Client,
    pub autoscaling: aws_sdk_autoscaling::Client,
    pub sns: aws_sdk_sns::Client,
    pub cloudfront: aws_sdk_cloudfront::Client,
    pub route53: aws_sdk_route53::Client,
    pub apigateway: aws_sdk_apigatewayv2::Client,
    /// REST APIs (API Gateway version 1).
    pub restapi: aws_sdk_apigateway::Client,
    pub kinesis: aws_sdk_kinesis::Client,
    pub kms: aws_sdk_kms::Client,
    /// Step Functions, without the endpoint host prefixes (see [`NoHostPrefix`]).
    pub sfn: aws_sdk_sfn::Client,
    /// Cognito user pools.
    pub cognito: aws_sdk_cognitoidentityprovider::Client,
    /// Cognito identity pools.
    pub identity: aws_sdk_cognitoidentity::Client,
    pub cloudtrail: aws_sdk_cloudtrail::Client,
    /// AWS Config.
    pub config: aws_sdk_config::Client,
    /// Athena, in AWS JSON 1.1: the emulator answers nothing else (the crate is pinned for it).
    pub athena: aws_sdk_athena::Client,
    /// The Glue Data Catalog.
    pub glue: aws_sdk_glue::Client,
    /// AWS Backup.
    pub backup: aws_sdk_backup::Client,
    pub ca_pem: Arc<Vec<u8>>,
}

type TStamp = (Option<SystemTime>, Option<SystemTime>);

/// The emulator writes new keys and a new certificate on every start, so clients are rebuilt
/// whenever those files change. Never falls back to the default credential chain: that could
/// silently use real AWS credentials.
#[derive(Clone)]
pub struct AwsClients {
    settings: Arc<EmulatorSettings>,
    inner: Arc<RwLock<Option<(TStamp, Clients)>>>,
}

impl AwsClients {
    pub fn new(settings: EmulatorSettings) -> Self {
        Self {
            settings: Arc::new(settings),
            inner: Arc::new(RwLock::new(None)),
        }
    }

    pub fn settings(&self) -> &EmulatorSettings {
        &self.settings
    }

    pub async fn get(&self) -> Result<Clients, EmulatorFilesError> {
        let stamp = self.stamp().await;
        if stamp.0.is_none() || stamp.1.is_none() {
            return Err(EmulatorFilesError::Missing(self.settings.files_dir()));
        }
        if let Some((current, clients)) = self.inner.read().await.as_ref()
            && *current == stamp
        {
            return Ok(clients.clone());
        }
        let clients = build(&self.settings).await?;
        *self.inner.write().await = Some((stamp, clients.clone()));
        tracing::info!(endpoint = %self.settings.endpoint_url(), "built AWS clients for the emulator");
        Ok(clients)
    }

    async fn stamp(&self) -> TStamp {
        let modified = |path| async move { tokio::fs::metadata(path).await.ok()?.modified().ok() };
        (
            modified(self.settings.credentials_file()).await,
            modified(self.settings.ca_file()).await,
        )
    }
}

/// Some operations put a prefix before the endpoint's host: Step Functions sends StartSyncExecution
/// and TestState to `sync-<host>`. With the emulator's `127.0.0.1` that host doesn't exist, so the
/// prefix is dropped (the JavaScript SDK's `disableHostPrefix`). The operation stores the prefix
/// before it runs; this removes it before the request gets its endpoint.
#[derive(Debug)]
pub struct NoHostPrefix;

impl Intercept for NoHostPrefix {
    fn name(&self) -> &'static str {
        "NoHostPrefix"
    }

    fn modify_before_retry_loop(
        &self,
        _context: &mut BeforeTransmitInterceptorContextMut<'_>,
        _components: &RuntimeComponents,
        cfg: &mut ConfigBag,
    ) -> Result<(), BoxError> {
        cfg.interceptor_state().unset::<EndpointPrefix>();
        Ok(())
    }
}

fn ini_value(text: &str, key: &str) -> Option<String> {
    text.lines()
        .filter_map(|line| line.split_once('='))
        .find(|(k, _)| k.trim() == key)
        .map(|(_, v)| v.trim().to_owned())
}

async fn build(settings: &EmulatorSettings) -> Result<Clients, EmulatorFilesError> {
    let missing = |_| EmulatorFilesError::Missing(settings.files_dir());
    let ini = tokio::fs::read_to_string(settings.credentials_file())
        .await
        .map_err(missing)?;
    let ca_pem = tokio::fs::read(settings.ca_file()).await.map_err(missing)?;
    let id = ini_value(&ini, "aws_access_key_id").ok_or(EmulatorFilesError::Malformed)?;
    let secret = ini_value(&ini, "aws_secret_access_key").ok_or(EmulatorFilesError::Malformed)?;

    // Trust only the emulator's own self-signed certificate.
    let tls_context = TlsContext::builder()
        .with_trust_store(
            TrustStore::empty()
                .with_native_roots(false)
                .with_pem_certificate(ca_pem.clone()),
        )
        .build()
        .map_err(|e| EmulatorFilesError::Tls(e.to_string()))?;
    let http_client = HttpClientBuilder::new()
        .tls_provider(tls::Provider::Rustls(CryptoMode::AwsLc))
        .tls_context(tls_context)
        .build_https();

    let config = aws_config::defaults(BehaviorVersion::latest())
        .endpoint_url(settings.endpoint_url())
        .region(Region::new(settings.emulator_region.clone()))
        .credentials_provider(Credentials::new(id, secret, None, None, "aws-emulator"))
        .http_client(http_client)
        .retry_config(RetryConfig::disabled())
        .timeout_config(
            TimeoutConfig::builder()
                .connect_timeout(Duration::from_secs(2))
                .build(),
        )
        .load()
        .await;

    // The emulator serves S3 only in path style.
    let s3 = aws_sdk_s3::config::Builder::from(&config)
        .force_path_style(true)
        .build();
    // IAM is global: always signed for us-east-1.
    let iam = aws_sdk_iam::config::Builder::from(&config)
        .region(Region::new("us-east-1"))
        .build();
    // Global services: their API lives in us-east-1 whatever the emulator's region.
    let cloudfront = aws_sdk_cloudfront::config::Builder::from(&config)
        .region(Region::new("us-east-1"))
        .build();
    let route53 = aws_sdk_route53::config::Builder::from(&config)
        .region(Region::new("us-east-1"))
        .build();

    let sfn = aws_sdk_sfn::config::Builder::from(&config)
        .interceptor(NoHostPrefix)
        .build();

    Ok(Clients {
        s3: aws_sdk_s3::Client::from_conf(s3),
        dynamodb: aws_sdk_dynamodb::Client::new(&config),
        iam: aws_sdk_iam::Client::from_conf(iam),
        sts: aws_sdk_sts::Client::new(&config),
        sqs: aws_sdk_sqs::Client::new(&config),
        ssm: aws_sdk_ssm::Client::new(&config),
        secrets: aws_sdk_secretsmanager::Client::new(&config),
        ec2: aws_sdk_ec2::Client::new(&config),
        elb: aws_sdk_elasticloadbalancingv2::Client::new(&config),
        rds: aws_sdk_rds::Client::new(&config),
        efs: aws_sdk_efs::Client::new(&config),
        elasticache: aws_sdk_elasticache::Client::new(&config),
        eventbridge: aws_sdk_eventbridge::Client::new(&config),
        scheduler: aws_sdk_scheduler::Client::new(&config),
        cloudwatch: aws_sdk_cloudwatch::Client::new(&config),
        lambda: aws_sdk_lambda::Client::new(&config),
        logs: aws_sdk_cloudwatchlogs::Client::new(&config),
        tagging: aws_sdk_resourcegroupstagging::Client::new(&config),
        autoscaling: aws_sdk_autoscaling::Client::new(&config),
        sns: aws_sdk_sns::Client::new(&config),
        cloudfront: aws_sdk_cloudfront::Client::from_conf(cloudfront),
        route53: aws_sdk_route53::Client::from_conf(route53),
        apigateway: aws_sdk_apigatewayv2::Client::new(&config),
        restapi: aws_sdk_apigateway::Client::new(&config),
        kinesis: aws_sdk_kinesis::Client::new(&config),
        kms: aws_sdk_kms::Client::new(&config),
        sfn: aws_sdk_sfn::Client::from_conf(sfn),
        cognito: aws_sdk_cognitoidentityprovider::Client::new(&config),
        identity: aws_sdk_cognitoidentity::Client::new(&config),
        cloudtrail: aws_sdk_cloudtrail::Client::new(&config),
        config: aws_sdk_config::Client::new(&config),
        athena: aws_sdk_athena::Client::new(&config),
        glue: aws_sdk_glue::Client::new(&config),
        backup: aws_sdk_backup::Client::new(&config),
        ca_pem: Arc::new(ca_pem),
    })
}
