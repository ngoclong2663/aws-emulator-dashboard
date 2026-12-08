use async_trait::async_trait;
use aws_sdk_cloudwatch::types::DimensionFilter;
use cloudwatch::{
    CloudWatchUseCases,
    domain::{Alarm, AlarmMetric},
};
use shared::aws::{AwsClients, aws_failure};

use crate::{error::AutoScalingError, ports::out::AlarmSource};

/// [`AlarmSource`]: the alarms as the CloudWatch module reads them, and ListMetrics through the SDK.
pub struct CloudWatchAlarms {
    cloudwatch: CloudWatchUseCases,
    aws: AwsClients,
}

impl CloudWatchAlarms {
    pub fn new(cloudwatch: CloudWatchUseCases, aws: AwsClients) -> Self {
        Self { cloudwatch, aws }
    }
}

#[async_trait]
impl AlarmSource for CloudWatchAlarms {
    async fn alarms(&self) -> Result<Vec<Alarm>, AutoScalingError> {
        Ok(self.cloudwatch.list_alarms().await?)
    }

    async fn has_data(&self, metric: &AlarmMetric) -> Result<bool, AutoScalingError> {
        let c = self.aws.get().await?;
        let filters = metric
            .dimensions
            .iter()
            .map(|d| {
                DimensionFilter::builder()
                    .name(&d.name)
                    .value(&d.value)
                    .build()
            })
            .collect();
        let out = c
            .cloudwatch
            .list_metrics()
            .namespace(&metric.namespace)
            .metric_name(&metric.name)
            .set_dimensions(Some(filters))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .metrics()
            .iter()
            .any(|m| m.dimensions().len() == metric.dimensions.len()))
    }
}
