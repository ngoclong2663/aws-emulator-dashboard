use super::CloudWatchUseCases;
use crate::{
    domain::{MetricDataInput, Point},
    error::CloudWatchError,
};

impl CloudWatchUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn metric_data(
        &self,
        input: &MetricDataInput,
    ) -> Result<Vec<Point>, CloudWatchError> {
        self.points_of(&input.metric, input.minutes * 60).await
    }
}
