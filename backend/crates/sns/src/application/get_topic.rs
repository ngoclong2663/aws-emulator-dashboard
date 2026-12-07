use futures::future::try_join_all;

use super::SnsUseCases;
use crate::{
    domain::{TopicDetails, rules},
    error::{Missing, SnsError},
};

impl SnsUseCases {
    /// With its subscriptions (by protocol, endpoint, then ARN), tags and the last hour's counts.
    #[tracing::instrument(skip(self))]
    pub async fn get_topic(&self, arn: &str) -> Result<TopicDetails, SnsError> {
        let work = async {
            let a = self.store.topic_attributes(arn).await?;
            let name = rules::name_of(arn);
            let (listed, mut tags, counts) =
                tokio::try_join!(self.store.subscriptions(arn), self.store.tags(arn), async {
                    Ok(self.store.counts(&name).await)
                },)?;
            let found = listed.into_iter().map(|s| self.subscription(s, arn));
            let mut subscriptions = try_join_all(found).await?;
            tags.sort_by(|x, y| x.key.cmp(&y.key));
            subscriptions.sort_by(|x, y| {
                let arn = |s: &crate::domain::Subscription| s.arn.clone().unwrap_or_default();
                x.protocol
                    .cmp(&y.protocol)
                    .then_with(|| x.endpoint.cmp(&y.endpoint))
                    .then_with(|| arn(x).cmp(&arn(y)))
            });
            let get = |key: &str| a.get(key).map(String::as_str);
            Ok(TopicDetails {
                content_based_deduplication: get("ContentBasedDeduplication") == Some("true"),
                policy: get("Policy").filter(|p| !p.is_empty()).map(str::to_owned),
                topic: rules::topic_of(arn, Some(&a)),
                tags,
                subscriptions,
                counts,
            })
        };
        work.await.map_err(|e: SnsError| e.about(Missing::Topic))
    }
}
