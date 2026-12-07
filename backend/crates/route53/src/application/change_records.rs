use super::Route53UseCases;
use crate::{
    domain::{Change, ChangeAction, ChangeInput, ChangeStatus, rules},
    error::{Missing, Route53Error},
};

impl Route53UseCases {
    /// One batch, so an edit is all or nothing: the same record is upserted, a renamed one
    /// deleted then created.
    #[tracing::instrument(skip(self))]
    pub async fn change_records(&self, input: &ChangeInput) -> Result<ChangeStatus, Route53Error> {
        let same = match (&input.remove, &input.put) {
            (Some(r), Some(p)) => rules::identity(r) == rules::identity(p),
            _ => false,
        };
        let mut changes = Vec::new();
        if let Some(r) = input.remove.as_ref().filter(|_| !same) {
            changes.push(Change {
                action: ChangeAction::Delete,
                record: r.clone(),
            });
        }
        if let Some(p) = &input.put {
            changes.push(Change {
                action: ChangeAction::Upsert,
                record: p.clone(),
            });
        }
        let status = self.store.change(&input.zone_id, &changes).await;
        let status = status.map_err(|e| e.worded(Missing::Zone))?;
        Ok(ChangeStatus { status })
    }
}
