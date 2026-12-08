use apigateway::ApiGatewayState;
use athena::AthenaState;
use autoscaling::AutoScalingState;
use awsconfig::ConfigState;
use axum::extract::FromRef;
use backup::BackupState;
use cloudfront::CloudFrontState;
use cloudtrail::CloudTrailState;
use cloudwatch::CloudWatchState;
use cognito::CognitoState;
use dynamodb::DynamoDbState;
use ec2::Ec2State;
use elasticache::ElastiCacheState;
use elb::ElbState;
use events::EventsState;
use glue::GlueState;
use iam::IamState;
use kinesis::KinesisState;
use kms::KmsState;
use lambda::LambdaState;
use logs::LogsState;
use rds::RdsState;
use route53::Route53State;
use s3::S3State;
use secrets::SecretsState;
use shared::aws::AwsClients;
use sns::SnsState;
use sqs::SqsState;
use ssm::SsmState;
use stepfunctions::StepFunctionsState;
use tags::TagsState;
use vpc::VpcState;

#[derive(Clone)]
pub struct AppState {
    pub aws: AwsClients,
    pub s3: S3State,
    pub dynamodb: DynamoDbState,
    pub iam: IamState,
    pub sqs: SqsState,
    pub ssm: SsmState,
    pub secrets: SecretsState,
    pub vpc: VpcState,
    pub ec2: Ec2State,
    pub elb: ElbState,
    pub rds: RdsState,
    pub elasticache: ElastiCacheState,
    pub events: EventsState,
    pub lambda: LambdaState,
    pub tags: TagsState,
    pub sns: SnsState,
    pub kinesis: KinesisState,
    pub kms: KmsState,
    pub route53: Route53State,
    pub cloudfront: CloudFrontState,
    pub cloudwatch: CloudWatchState,
    pub autoscaling: AutoScalingState,
    pub apigateway: ApiGatewayState,
    pub stepfunctions: StepFunctionsState,
    pub cognito: CognitoState,
    pub cloudtrail: CloudTrailState,
    pub config: ConfigState,
    pub glue: GlueState,
    pub athena: AthenaState,
    pub backup: BackupState,
    pub logs: LogsState,
}

impl FromRef<AppState> for S3State {
    fn from_ref(app: &AppState) -> Self {
        app.s3.clone()
    }
}

impl FromRef<AppState> for DynamoDbState {
    fn from_ref(app: &AppState) -> Self {
        app.dynamodb.clone()
    }
}

impl FromRef<AppState> for IamState {
    fn from_ref(app: &AppState) -> Self {
        app.iam.clone()
    }
}

impl FromRef<AppState> for SqsState {
    fn from_ref(app: &AppState) -> Self {
        app.sqs.clone()
    }
}

impl FromRef<AppState> for SsmState {
    fn from_ref(app: &AppState) -> Self {
        app.ssm.clone()
    }
}

impl FromRef<AppState> for SecretsState {
    fn from_ref(app: &AppState) -> Self {
        app.secrets.clone()
    }
}

impl FromRef<AppState> for VpcState {
    fn from_ref(app: &AppState) -> Self {
        app.vpc.clone()
    }
}

impl FromRef<AppState> for Ec2State {
    fn from_ref(app: &AppState) -> Self {
        app.ec2.clone()
    }
}

impl FromRef<AppState> for ElbState {
    fn from_ref(app: &AppState) -> Self {
        app.elb.clone()
    }
}

impl FromRef<AppState> for RdsState {
    fn from_ref(app: &AppState) -> Self {
        app.rds.clone()
    }
}

impl FromRef<AppState> for ElastiCacheState {
    fn from_ref(app: &AppState) -> Self {
        app.elasticache.clone()
    }
}

impl FromRef<AppState> for EventsState {
    fn from_ref(app: &AppState) -> Self {
        app.events.clone()
    }
}

impl FromRef<AppState> for LambdaState {
    fn from_ref(app: &AppState) -> Self {
        app.lambda.clone()
    }
}

impl FromRef<AppState> for TagsState {
    fn from_ref(app: &AppState) -> Self {
        app.tags.clone()
    }
}

impl FromRef<AppState> for SnsState {
    fn from_ref(app: &AppState) -> Self {
        app.sns.clone()
    }
}

impl FromRef<AppState> for KinesisState {
    fn from_ref(app: &AppState) -> Self {
        app.kinesis.clone()
    }
}

impl FromRef<AppState> for KmsState {
    fn from_ref(app: &AppState) -> Self {
        app.kms.clone()
    }
}

impl FromRef<AppState> for Route53State {
    fn from_ref(app: &AppState) -> Self {
        app.route53.clone()
    }
}

impl FromRef<AppState> for CloudFrontState {
    fn from_ref(app: &AppState) -> Self {
        app.cloudfront.clone()
    }
}

impl FromRef<AppState> for CloudWatchState {
    fn from_ref(app: &AppState) -> Self {
        app.cloudwatch.clone()
    }
}

impl FromRef<AppState> for LogsState {
    fn from_ref(app: &AppState) -> Self {
        app.logs.clone()
    }
}

impl FromRef<AppState> for AutoScalingState {
    fn from_ref(app: &AppState) -> Self {
        app.autoscaling.clone()
    }
}

impl FromRef<AppState> for ApiGatewayState {
    fn from_ref(app: &AppState) -> Self {
        app.apigateway.clone()
    }
}

impl FromRef<AppState> for CognitoState {
    fn from_ref(app: &AppState) -> Self {
        app.cognito.clone()
    }
}

impl FromRef<AppState> for StepFunctionsState {
    fn from_ref(app: &AppState) -> Self {
        app.stepfunctions.clone()
    }
}

impl FromRef<AppState> for CloudTrailState {
    fn from_ref(app: &AppState) -> Self {
        app.cloudtrail.clone()
    }
}

impl FromRef<AppState> for ConfigState {
    fn from_ref(app: &AppState) -> Self {
        app.config.clone()
    }
}

impl FromRef<AppState> for GlueState {
    fn from_ref(app: &AppState) -> Self {
        app.glue.clone()
    }
}

impl FromRef<AppState> for AthenaState {
    fn from_ref(app: &AppState) -> Self {
        app.athena.clone()
    }
}

impl FromRef<AppState> for BackupState {
    fn from_ref(app: &AppState) -> Self {
        app.backup.clone()
    }
}
