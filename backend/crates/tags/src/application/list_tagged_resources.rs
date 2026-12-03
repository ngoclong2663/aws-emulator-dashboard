use std::collections::BTreeSet;

use super::TagsUseCases;
use crate::{
    domain::{TaggedResource, rules},
    error::TagsError,
};

impl TagsUseCases {
    /// The resources with this tag (any value when `value` is None), sorted by service, type and name.
    #[tracing::instrument(skip(self))]
    pub async fn list_tagged_resources(
        &self,
        key: &str,
        value: Option<&str>,
    ) -> Result<Vec<TaggedResource>, TagsError> {
        let found: Vec<_> = self
            .everything()
            .await?
            .into_iter()
            .filter(|f| rules::has_tag(&f.tags, key, value))
            .collect();
        let kinds: BTreeSet<String> = found
            .iter()
            .map(|f| {
                let p = rules::parse_arn(&f.arn);
                format!("{}:{}", p.service, p.kind)
            })
            .collect();
        let extras = if found.is_empty() {
            Default::default()
        } else {
            self.store.extras(&kinds).await?
        };
        let mut all: Vec<TaggedResource> = found
            .into_iter()
            .map(|f| {
                let parts = rules::parse_arn(&f.arn);
                let extra = extras.get(&parts.id).cloned().unwrap_or_default();
                let vpc_id = if parts.service == "ec2" && parts.kind == "vpc" {
                    Some(parts.id.clone())
                } else {
                    f.vpc_id.clone().or(extra.vpc_id)
                };
                TaggedResource {
                    name: rules::name_of(&parts, &f.tags, extra.name.as_deref()),
                    arn: f.arn,
                    service: parts.service,
                    kind: parts.kind,
                    id: parts.id,
                    vpc_id,
                    tags: f.tags,
                }
            })
            .collect();
        all.sort_by(|a, b| {
            (&a.service, &a.kind, &a.name, &a.arn).cmp(&(&b.service, &b.kind, &b.name, &b.arn))
        });
        Ok(all)
    }
}
