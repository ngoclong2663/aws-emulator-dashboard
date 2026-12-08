//! The composition root: the only place that names concrete adapters.

use std::sync::Arc;

use apigateway::{ApiGatewayState, ApiGatewayUseCases};
use athena::{AthenaState, AthenaUseCases, adapters::AwsQueryStore};
use autoscaling::{
    AutoScalingState, AutoScalingUseCases,
    adapters::{AwsScalingStore, CloudWatchAlarms},
};
use awsconfig::{
    ConfigState, ConfigUseCases,
    adapters::{AwsConfigStore, AwsSettingsReader},
};
use backup::{
    BackupState, BackupUseCases,
    adapters::{AwsBackupStore, AwsResourceReader, AwsRoleReader},
};
use cloudfront::{
    CloudFrontState, CloudFrontUseCases,
    adapters::{AwsDistributionStore, HttpsEdge},
};
use cloudtrail::{
    CloudTrailState, CloudTrailUseCases,
    adapters::{AwsAccountStore, AwsBucketStore, AwsTrailStore},
};
use cloudwatch::{
    CloudWatchState, CloudWatchUseCases,
    adapters::{AwsMetricStore, SnsTopicLookup},
};
use cognito::{
    CognitoState, CognitoUseCases,
    adapters::{
        AwsFunctionStore as CognitoFunctionStore, AwsIdentityStore as CognitoIdentityStore,
        AwsRoleStore as CognitoRoleStore, AwsUserPoolStore, EmulatorKeys,
    },
    application::Ports as CognitoPorts,
};
use dynamodb::{DynamoDbState, DynamoDbUseCases, adapters::AwsTableStore};
use ec2::{Ec2State, Ec2UseCases, adapters::AwsComputeStore};
use elasticache::{ElastiCacheState, ElastiCacheUseCases, adapters::AwsCacheStore};
use elb::{ElbState, ElbUseCases, adapters::AwsBalancerStore};
use events::{EventsState, EventsUseCases, adapters::AwsEventStore};
use glue::{
    GlueState, GlueUseCases,
    adapters::{AwsCatalogStore, AwsFileStore},
};
use iam::{IamState, IamUseCases, adapters::AwsIdentityStore};
use kinesis::{KinesisState, KinesisUseCases, adapters::AwsStreamStore};
use kms::{KmsState, KmsUseCases, adapters::AwsKeyStore};
use lambda::{LambdaState, LambdaUseCases, adapters::AwsFunctionStore};
use logs::{LogsState, LogsUseCases, adapters::AwsLogStore};
use rds::{RdsState, RdsUseCases, adapters::AwsDatabaseStore};
use route53::{Route53State, Route53UseCases, adapters::AwsZoneStore};
use s3::{S3State, S3UseCases, adapters::AwsS3Store};
use secrets::{SecretsState, SecretsUseCases, adapters::AwsSecretStore};
use shared::aws::AwsClients;
use sns::{SnsState, SnsUseCases, adapters::AwsTopicStore};
use sqs::{SqsState, SqsUseCases, adapters::AwsQueueStore};
use ssm::{SsmState, SsmUseCases, adapters::AwsParameterStore};
use stepfunctions::{
    StepFunctionsState, StepFunctionsUseCases,
    adapters::{AwsLogStore as SfnLogStore, AwsRoleStore, AwsStatesStore},
};
use tags::{
    TagsState, TagsUseCases,
    adapters::{AwsPriceList, AwsTagStore, FileSavedPrices},
};
use vpc::{VpcState, VpcUseCases, adapters::AwsNetworkStore};

use crate::{config::AppConfig, state::AppState};

pub fn build_state(config: &AppConfig) -> AppState {
    let aws = AwsClients::new(config.emulator.clone());

    // Adapters
    let glue = GlueUseCases::new(
        Arc::new(AwsCatalogStore::new(aws.clone())),
        Arc::new(AwsFileStore::new(aws.clone())),
    );
    let object_store = Arc::new(AwsS3Store::new(aws.clone()));
    let table_store = Arc::new(AwsTableStore::new(aws.clone()));
    let identity_store = Arc::new(AwsIdentityStore::new(aws.clone()));
    let queue_store = Arc::new(AwsQueueStore::new(aws.clone()));
    let parameter_store = Arc::new(AwsParameterStore::new(aws.clone()));
    let compute_store = Arc::new(AwsComputeStore::new(aws.clone()));
    let balancer_store = Arc::new(AwsBalancerStore::new(aws.clone()));
    let database_store = Arc::new(AwsDatabaseStore::new(aws.clone()));
    let cache_store = Arc::new(AwsCacheStore::new(aws.clone()));
    let event_store = Arc::new(AwsEventStore::new(aws.clone()));
    let network_store = Arc::new(AwsNetworkStore::new(aws.clone()));
    let secret_store = Arc::new(AwsSecretStore::new(aws.clone()));
    let sns = SnsUseCases::new(Arc::new(AwsTopicStore::new(aws.clone())));
    let cloudwatch = CloudWatchUseCases::new(
        Arc::new(AwsMetricStore::new(aws.clone())),
        Arc::new(SnsTopicLookup::new(sns.clone())),
    );

    AppState {
        s3: S3State {
            use_cases: S3UseCases::new(object_store, config.emulator.max_upload_bytes()),
        },
        dynamodb: DynamoDbState {
            use_cases: DynamoDbUseCases::new(table_store),
        },
        iam: IamState {
            use_cases: IamUseCases::new(identity_store),
        },
        sqs: SqsState {
            use_cases: SqsUseCases::new(queue_store),
        },
        ssm: SsmState {
            use_cases: SsmUseCases::new(parameter_store),
        },
        secrets: SecretsState {
            use_cases: SecretsUseCases::new(secret_store),
        },
        vpc: VpcState {
            use_cases: VpcUseCases::new(network_store),
        },
        ec2: Ec2State {
            use_cases: Ec2UseCases::new(compute_store),
        },
        elb: ElbState {
            use_cases: ElbUseCases::new(balancer_store),
        },
        rds: RdsState {
            use_cases: RdsUseCases::new(database_store),
        },
        elasticache: ElastiCacheState {
            use_cases: ElastiCacheUseCases::new(cache_store),
        },
        events: EventsState {
            use_cases: EventsUseCases::new(event_store),
        },
        lambda: LambdaState {
            use_cases: LambdaUseCases::new(Arc::new(AwsFunctionStore::new(aws.clone()))),
        },
        tags: TagsState {
            use_cases: TagsUseCases::new(
                Arc::new(AwsTagStore::new(aws.clone())),
                Arc::new(AwsPriceList::new()),
                Arc::new(FileSavedPrices::new()),
                aws.settings().emulator_region.clone(),
            ),
        },
        autoscaling: AutoScalingState {
            use_cases: AutoScalingUseCases::new(
                Arc::new(AwsScalingStore::new(aws.clone())),
                Arc::new(CloudWatchAlarms::new(cloudwatch.clone(), aws.clone())),
            ),
        },
        apigateway: ApiGatewayState {
            use_cases: ApiGatewayUseCases::new(
                Arc::new(apigateway::adapters::AwsGatewayStore::new(aws.clone())),
                Arc::new(apigateway::adapters::AwsFunctionStore::new(aws.clone())),
                Arc::new(apigateway::adapters::HttpsInvoker::new(aws.clone())),
                aws.settings().endpoint_url(),
                aws.settings().emulator_region.clone(),
            ),
        },
        stepfunctions: StepFunctionsState {
            use_cases: StepFunctionsUseCases::new(
                Arc::new(AwsStatesStore::new(aws.clone())),
                Arc::new(AwsRoleStore::new(aws.clone())),
                Arc::new(SfnLogStore::new(aws.clone())),
                aws.settings().emulator_region.clone(),
            ),
        },
        cloudtrail: CloudTrailState {
            use_cases: CloudTrailUseCases::new(
                Arc::new(AwsTrailStore::new(aws.clone())),
                Arc::new(AwsBucketStore::new(aws.clone())),
                Arc::new(AwsAccountStore::new(aws.clone())),
            ),
        },
        config: ConfigState {
            use_cases: ConfigUseCases::new(
                Arc::new(AwsConfigStore::new(aws.clone())),
                Arc::new(AwsSettingsReader::new(aws.clone())),
                Arc::new(AwsBucketStore::new(aws.clone())),
                Arc::new(AwsAccountStore::new(aws.clone())),
            ),
        },
        glue: GlueState {
            use_cases: glue.clone(),
        },
        athena: AthenaState {
            use_cases: AthenaUseCases::new(Arc::new(AwsQueryStore::new(aws.clone())), glue),
        },
        backup: BackupState {
            use_cases: BackupUseCases::new(
                Arc::new(AwsBackupStore::new(aws.clone())),
                Arc::new(AwsRoleReader::new(aws.clone())),
                Arc::new(AwsResourceReader::new(aws.clone())),
                Arc::new(AwsAccountStore::new(aws.clone())),
                aws.settings().emulator_region.clone(),
            ),
        },
        cognito: CognitoState {
            use_cases: CognitoUseCases::new(
                CognitoPorts {
                    pools: Arc::new(AwsUserPoolStore::new(aws.clone())),
                    identity: Arc::new(CognitoIdentityStore::new(aws.clone())),
                    roles: Arc::new(CognitoRoleStore::new(aws.clone())),
                    functions: Arc::new(CognitoFunctionStore::new(aws.clone())),
                    keys: Arc::new(EmulatorKeys::new(aws.clone())),
                },
                aws.settings().endpoint_url(),
                aws.settings().emulator_region.clone(),
            ),
        },
        cloudwatch: CloudWatchState {
            use_cases: cloudwatch,
        },
        logs: LogsState {
            use_cases: LogsUseCases::new(Arc::new(AwsLogStore::new(aws.clone()))),
        },
        sns: SnsState { use_cases: sns },
        kinesis: KinesisState {
            use_cases: KinesisUseCases::new(Arc::new(AwsStreamStore::new(aws.clone()))),
        },
        kms: KmsState {
            use_cases: KmsUseCases::new(Arc::new(AwsKeyStore::new(aws.clone()))),
        },
        route53: Route53State {
            use_cases: Route53UseCases::new(Arc::new(AwsZoneStore::new(aws.clone()))),
        },
        cloudfront: CloudFrontState {
            use_cases: CloudFrontUseCases::new(
                Arc::new(AwsDistributionStore::new(aws.clone())),
                Arc::new(HttpsEdge::new()),
                aws.settings().emulator_port,
            ),
        },
        aws,
    }
}
