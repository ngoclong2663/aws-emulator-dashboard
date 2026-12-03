use super::TagsUseCases;
use crate::{
    domain::{TagDiagram, TaggedResource, diagram},
    error::TagsError,
};

impl TagsUseCases {
    /// The resources with this tag, where they sit and how they link.
    #[tracing::instrument(skip(self))]
    pub async fn tag_diagram(
        &self,
        key: &str,
        value: Option<&str>,
    ) -> Result<TagDiagram, TagsError> {
        let resources = self.list_tagged_resources(key, value).await?;
        self.tag_diagram_of(resources).await
    }

    /// The diagram of these resources.
    pub(super) async fn tag_diagram_of(
        &self,
        resources: Vec<TaggedResource>,
    ) -> Result<TagDiagram, TagsError> {
        let wiring = if resources.is_empty() {
            Default::default()
        } else {
            self.store.wiring(&resources).await?
        };
        Ok(diagram::diagram(resources, wiring))
    }
}
