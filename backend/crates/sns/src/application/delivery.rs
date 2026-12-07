//! Whether SNS can deliver to a subscription: what the emulator checks (measured), read the same
//! way as EventBridge's targets, with SNS as the sender.

use events::domain::access::{INVOKE_FUNCTION, Request, SEND_TO_QUEUE, access_of};

use super::SnsUseCases;
use crate::{
    domain::{
        Access, DeliveryCheck, FunctionLookup, KeyAccess, ListedSubscription, QueueKey,
        QueueLookup, Subscription,
        rules::{self, DECRYPT, GENERATE_DATA_KEY, SNS},
    },
    error::SnsError,
};

type R<T> = Result<T, SnsError>;

impl SnsUseCases {
    /// Whether SNS may use a queue's key: its state, then its policy for both GenerateDataKey and
    /// Decrypt.
    async fn key_access(&self, key_id: &str, topic_arn: &str, account_id: &str) -> R<QueueKey> {
        let Some(meta) = self.store.describe_key(key_id).await? else {
            return Ok(QueueKey {
                id: key_id.to_owned(),
                arn: None,
                access: KeyAccess::Missing,
            });
        };
        let access = match rules::key_state_access(&meta) {
            Some(access) => access,
            None => {
                let policy = self.store.key_policy(&meta.key_id).await?;
                let of = |actions| {
                    let request = Request {
                        resource_arn: meta.arn.as_deref().unwrap_or_default(),
                        rule_arn: topic_arn,
                        account_id,
                        actions,
                        service: Some(SNS),
                    };
                    access_of(policy.as_deref(), &request)
                };
                rules::key_access(of(GENERATE_DATA_KEY), of(DECRYPT))
            }
        };
        Ok(QueueKey {
            id: key_id.to_owned(),
            arn: meta.arn,
            access,
        })
    }

    /// A queue of the topic's own account and Region: its policy, and its key. None for anything
    /// else.
    async fn queue_check(
        &self,
        queue_arn: &str,
        topic_arn: &str,
        with_key: bool,
    ) -> R<Option<(Access, Option<QueueKey>)>> {
        let Some((account_id, name)) = rules::own_queue(queue_arn, topic_arn) else {
            return Ok(None);
        };
        let (policy, key_id) = match self.store.queue(name).await? {
            QueueLookup::Missing => return Ok(Some((Access::Missing, None))),
            QueueLookup::Unreadable => return Ok(Some((Access::Unknown, None))),
            QueueLookup::Found { policy, kms_key_id } => (policy, kms_key_id),
        };
        let request = Request {
            resource_arn: queue_arn,
            rule_arn: topic_arn,
            account_id,
            actions: SEND_TO_QUEUE,
            service: Some(SNS),
        };
        let access = access_of(policy.as_deref(), &request);
        let Some(key_id) = key_id.filter(|_| with_key) else {
            return Ok(Some((access, None)));
        };
        match self.key_access(&key_id, topic_arn, account_id).await {
            Ok(key) => Ok(Some((access, Some(key)))),
            // Read with the queue: a policy may deny the console itself.
            Err(SnsError::Aws(f))
                if matches!(
                    f.code.as_deref(),
                    Some("AccessDenied" | "AccessDeniedException")
                ) =>
            {
                Ok(Some((Access::Unknown, None)))
            }
            Err(e) => Err(e),
        }
    }

    /// A function without a version or alias, of the topic's own account and Region.
    async fn function_check(&self, arn: &str, topic_arn: &str) -> R<Option<Access>> {
        let Some((account_id, name)) = rules::own_function(arn, topic_arn) else {
            return Ok(None);
        };
        Ok(Some(match self.store.function_policy(name).await? {
            FunctionLookup::Missing => Access::Missing,
            FunctionLookup::Found(policy) => {
                let request = Request {
                    resource_arn: arn,
                    rule_arn: topic_arn,
                    account_id,
                    actions: INVOKE_FUNCTION,
                    service: Some(SNS),
                };
                access_of(policy.as_deref(), &request)
            }
        }))
    }

    /// A subscription with its settings and, for a queue or a function, its delivery check.
    pub(super) async fn subscription(
        &self,
        s: ListedSubscription,
        topic_arn: &str,
    ) -> R<Subscription> {
        let confirmed = s.arn.starts_with("arn:");
        let mut sub = Subscription {
            arn: confirmed.then(|| s.arn.clone()),
            protocol: s.protocol,
            endpoint: s.endpoint,
            pending: !confirmed,
            raw: false,
            filter_policy: None,
            filter_policy_scope: "MessageAttributes".into(),
            dead_letter_queue_arn: None,
            check: None,
        };
        if !confirmed {
            return Ok(sub);
        }
        let a = self.store.subscription_attributes(&s.arn).await?;
        let get = |key: &str| a.get(key).map(String::as_str);
        sub.pending = get("PendingConfirmation") == Some("true");
        sub.raw = get("RawMessageDelivery") == Some("true");
        sub.filter_policy = get("FilterPolicy")
            .filter(|p| !p.is_empty())
            .map(str::to_owned);
        if get("FilterPolicyScope") == Some("MessageBody") {
            sub.filter_policy_scope = "MessageBody".into();
        }
        sub.dead_letter_queue_arn = rules::dead_letter_of(get("RedrivePolicy"));
        let dead_letter_access = match &sub.dead_letter_queue_arn {
            Some(queue) => self
                .queue_check(queue, topic_arn, false)
                .await?
                .map(|q| q.0),
            None => None,
        };
        sub.check = match sub.protocol.as_str() {
            "sqs" => {
                self.queue_check(&sub.endpoint, topic_arn, true)
                    .await?
                    .map(|(access, key)| DeliveryCheck {
                        access: Some(access),
                        key,
                        dead_letter_access,
                    })
            }
            "lambda" => self
                .function_check(&sub.endpoint, topic_arn)
                .await?
                .map(|access| DeliveryCheck {
                    access: Some(access),
                    key: None,
                    dead_letter_access,
                }),
            _ => None,
        };
        Ok(sub)
    }
}
