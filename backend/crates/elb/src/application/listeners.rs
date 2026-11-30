use super::{ElbUseCases, check};
use crate::{
    domain::{LoadBalancer, NewAction, checks, rules},
    error::ElbError,
};

fn check_listener(arn: &str) -> Result<(), ElbError> {
    check(rules::is_listener_arn(arn), "arn", "Not a listener ARN")
}

impl ElbUseCases {
    /// AWS refuses a group of another VPC; the emulator doesn't (measured). It checks the protocols
    /// itself.
    pub(super) async fn check_action(
        &self,
        lb: &LoadBalancer,
        port: i32,
        action: &NewAction,
    ) -> Result<(), ElbError> {
        if checks::redirects_to_itself(action, port) {
            return Err(ElbError::field("action", "This redirects to itself"));
        }
        if lb.kind == "network" && !checks::is_plain_forward(action) {
            return Err(ElbError::field("action", checks::NETWORK_ACTION));
        }
        if action.kind != "forward" {
            return Ok(());
        }
        let arns: Vec<&str> = action.target_groups.iter().map(|g| g.0.as_str()).collect();
        let vpcs = self.store.vpcs_of_groups(&arns).await?;
        if vpcs.iter().any(|v| v.as_deref() != Some(&lb.vpc_id)) {
            return Err(ElbError::field(
                "action",
                "The target group is in another VPC",
            ));
        }
        Ok(())
    }

    /// An identical listener would be returned as if it were new, so the port is checked first.
    async fn check_port(&self, lb: &str, port: i32, except: &str) -> Result<(), ElbError> {
        let listeners = self.store.listeners(lb).await?;
        if listeners.iter().any(|l| l.port == port && l.arn != except) {
            return Err(ElbError::conflict(
                "LISTENER_ALREADY_EXISTS",
                "The load balancer already has a listener on this port",
            ));
        }
        Ok(())
    }

    #[tracing::instrument(skip(self))]
    pub async fn create_listener(
        &self,
        load_balancer: &str,
        port: i32,
        action: &NewAction,
    ) -> Result<String, ElbError> {
        let is_arn = rules::is_load_balancer_arn(load_balancer);
        check(is_arn, "loadBalancerArn", "Not a load balancer ARN")?;
        checks::listener(port, action)?;
        let lb = self.store.load_balancer(load_balancer).await?;
        check(
            lb.kind == "application" || lb.kind == "network",
            "loadBalancerArn",
            "Choose an application or network load balancer",
        )?;
        self.check_action(&lb, port, action).await?;
        self.check_port(load_balancer, port, "").await?;
        self.store.create_listener(&lb, port, action).await
    }

    /// Its port and default action. The other rules stay, and so does stickiness, which isn't on
    /// the form.
    #[tracing::instrument(skip(self))]
    pub async fn update_listener(
        &self,
        arn: &str,
        port: i32,
        action: &NewAction,
    ) -> Result<(), ElbError> {
        check_listener(arn)?;
        checks::listener(port, action)?;
        let listener = self.store.listener(arn).await?;
        // Editing replaces the default action, so it must be one that the form can show completely.
        let plain = matches!(listener.action_kinds.as_slice(),
            [kind] if matches!(kind.as_str(), "forward" | "redirect" | "fixed-response"));
        if !plain || !matches!(listener.protocol.as_str(), "HTTP" | "TCP") {
            return Err(ElbError::conflict(
                "LISTENER_NOT_EDITABLE",
                "Only HTTP and TCP listeners with one plain action can be edited here",
            ));
        }
        let lb = self
            .store
            .load_balancer(&listener.load_balancer_arn)
            .await?;
        self.check_action(&lb, port, action).await?;
        self.check_port(&lb.arn, port, arn).await?;
        self.store
            .update_listener(arn, &lb, port, action, listener.stickiness)
            .await
    }

    /// Deleting a missing listener succeeds, so it is looked up first.
    #[tracing::instrument(skip(self))]
    pub async fn delete_listener(&self, arn: &str) -> Result<(), ElbError> {
        check_listener(arn)?;
        self.store.listener(arn).await?;
        self.store.delete_listener(arn).await
    }
}
