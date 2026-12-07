use serde_json::json;

use super::SnsUseCases;
use crate::{
    domain::SubscriptionUpdate,
    error::{Missing, SnsError},
};

impl SnsUseCases {
    /// One attribute at a time, as SNS takes them, the filter policy first: it is the one SNS may
    /// refuse. An empty filter policy removes it. A dead-letter queue can be set or changed, not
    /// removed: the emulator refuses an empty one (measured).
    #[tracing::instrument(skip(self, u), fields(arn = %u.arn))]
    pub async fn update_subscription(&self, u: &SubscriptionUpdate) -> Result<(), SnsError> {
        let work = async {
            self.store.subscription_attributes(&u.arn).await?;
            let set = |name: &'static str, value: String| async move {
                self.store
                    .set_subscription_attribute(&u.arn, name, &value)
                    .await
            };
            if let Some(policy) = &u.filter_policy {
                set("FilterPolicy", policy.clone()).await?;
            }
            if let Some(scope) = &u.filter_policy_scope {
                set("FilterPolicyScope", scope.clone()).await?;
            }
            if let Some(queue) = &u.dead_letter_queue_arn {
                let redrive = json!({ "deadLetterTargetArn": queue }).to_string();
                set("RedrivePolicy", redrive).await?;
            }
            if let Some(raw) = u.raw {
                set("RawMessageDelivery", raw.to_string()).await?;
            }
            Ok(())
        };
        work.await
            .map_err(|e: SnsError| e.about(Missing::Subscription))
    }
}
