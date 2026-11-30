use super::{ElbUseCases, check};
use crate::{
    domain::{NewAction, NewCondition, RuleHead, checks::Problem, conditions, rules},
    error::ElbError,
};

fn check_rule_arn(arn: &str) -> Result<(), ElbError> {
    check(rules::is_rule_arn(arn), "arn", "Not a rule ARN")
}

impl ElbUseCases {
    /// The emulator also takes rules on network load balancers (measured), which AWS refuses.
    async fn check_rule(&self, listener: &str, action: &NewAction) -> Result<(), ElbError> {
        let head = self.store.listener(listener).await?;
        let lb = self.store.load_balancer(&head.load_balancer_arn).await?;
        check(
            lb.kind == "application",
            "listenerArn",
            "Only application load balancers have rules",
        )?;
        self.check_action(&lb, head.port, action).await
    }

    /// (ARN, priority), without the default rule.
    async fn priorities_of(&self, listener: &str) -> Result<Vec<(String, u32)>, ElbError> {
        let all = self.store.rules(listener).await?;
        Ok(all
            .into_iter()
            .filter_map(|r| r.priority.map(|p| (r.arn, p)))
            .collect())
    }

    /// Priority None: after the others.
    #[tracing::instrument(skip(self))]
    pub async fn create_rule(
        &self,
        listener: &str,
        priority: Option<i64>,
        new: &[NewCondition],
        action: &NewAction,
    ) -> Result<String, ElbError> {
        let in_range = |p: i64| (1..=i64::from(conditions::MAX_PRIORITY)).contains(&p);
        let mut problems: Vec<Problem> = Vec::new();
        if !rules::is_listener_arn(listener) {
            problems.push(("listenerArn", "Not a listener ARN".into()));
        }
        if !priority.is_none_or(in_range) {
            problems.push(("priority", "Priority: 1–50000".into()));
        }
        problems.extend(conditions::rule(new, action).err().into_iter().flatten());
        if !problems.is_empty() {
            return Err(problems.into());
        }
        self.check_rule(listener, action).await?;
        let priority = match priority {
            Some(p) => p as u32,
            None => {
                let used = self.priorities_of(listener).await?;
                let used: Vec<u32> = used.into_iter().map(|(_, p)| p).collect();
                conditions::next_priority(&used)
            }
        };
        self.store
            .create_rule(listener, priority, new, action)
            .await
    }

    async fn find_rule(&self, arn: &str) -> Result<RuleHead, ElbError> {
        check_rule_arn(arn)?;
        let head = self.store.rule(arn).await?;
        if head.rule.priority.is_none() {
            return Err(ElbError::conflict(
                "DEFAULT_RULE",
                "The default rule belongs to its listener: edit the listener instead",
            ));
        }
        Ok(head)
    }

    /// Its conditions and action. Stickiness isn't on the form, so an edit keeps it.
    #[tracing::instrument(skip(self))]
    pub async fn update_rule(
        &self,
        arn: &str,
        new: &[NewCondition],
        action: &NewAction,
    ) -> Result<(), ElbError> {
        check_rule_arn(arn)?;
        conditions::rule(new, action)?;
        let head = self.find_rule(arn).await?;
        if !head.rule.editable {
            return Err(ElbError::conflict(
                "RULE_NOT_EDITABLE",
                "This rule has something the form can't show, so it can't be edited here",
            ));
        }
        self.check_rule(&rules::listener_of(arn), action).await?;
        self.store
            .update_rule(arn, new, action, head.stickiness)
            .await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_rule(&self, arn: &str) -> Result<(), ElbError> {
        self.find_rule(arn).await?;
        self.store.delete_rule(arn).await
    }

    /// The whole order at once, so a rule added meanwhile isn't put in a place nobody chose.
    #[tracing::instrument(skip(self))]
    pub async fn set_order(&self, listener: &str, order: &[String]) -> Result<(), ElbError> {
        let is_arn = rules::is_listener_arn(listener);
        check(is_arn, "listener", "Not a listener ARN")?;
        check(order.len() <= 100, "order", "At most 100 rules")?;
        let all_arns = order.iter().all(|arn| rules::is_rule_arn(arn));
        check(all_arns, "order", "Not a rule ARN")?;
        self.store.listener(listener).await?;
        let current = self.priorities_of(listener).await?;
        match rules::reordered(&current, order) {
            None => Err(ElbError::conflict(
                "RULES_CHANGED",
                "The listener's rules have changed meanwhile: check the order again",
            )),
            Some(moved) if moved.is_empty() => Ok(()),
            Some(moved) => self.store.set_priorities(&moved).await,
        }
    }
}
