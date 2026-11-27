use axum::extract::FromRef;
use dynamodb::DynamoDbState;
use iam::IamState;
use s3::S3State;
use shared::aws::AwsClients;
use sqs::SqsState;

#[derive(Clone)]
pub struct AppState {
    pub aws: AwsClients,
    pub s3: S3State,
    pub dynamodb: DynamoDbState,
    pub iam: IamState,
    pub sqs: SqsState,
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
