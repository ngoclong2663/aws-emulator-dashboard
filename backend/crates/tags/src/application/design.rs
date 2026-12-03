use super::TagsUseCases;
use crate::{
    domain::design::{DesignNode, TagDesign},
    error::TagsError,
};

impl TagsUseCases {
    /// The resources with this tag as the architecture designer reads them: the diagram, with
    /// what each resource is.
    #[tracing::instrument(skip(self))]
    pub async fn tag_design(&self, key: &str, value: Option<&str>) -> Result<TagDesign, TagsError> {
        let resources = self.list_tagged_resources(key, value).await?;
        let mut facts = if resources.is_empty() {
            Default::default()
        } else {
            self.store.design_facts(&resources).await?
        };
        let diagram = self.tag_diagram_of(resources).await?;
        let nodes = diagram
            .nodes
            .into_iter()
            .map(|node| {
                let fact = facts.remove(&node.arn);
                DesignNode { node, fact }
            })
            .collect();
        Ok(TagDesign {
            region: self.region.clone(),
            nodes,
            links: diagram.links,
        })
    }
}
