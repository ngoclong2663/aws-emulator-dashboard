use async_trait::async_trait;
use aws_sdk_ssm::{
    primitives::DateTime,
    types::{
        ParameterMetadata, ParameterStringFilter, ParameterTier, ParameterType,
        ResourceTypeForTagging, Tag as AwsTag,
    },
};
use shared::aws::{AwsClients, AwsFailure, aws_failure};

use crate::{
    domain::{Parameter, ParameterValue, ParameterVersion, PutParameter, Tag},
    error::SsmError,
    ports::out::{ParameterStore, Selection},
};

/// [`ParameterStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsParameterStore {
    aws: AwsClients,
}

impl AwsParameterStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn ssm(&self) -> Result<aws_sdk_ssm::Client, SsmError> {
        Ok(self.aws.get().await?.ssm)
    }
}

/// The SDK's builders fail only when a required field is missing, which is a bug here.
fn build_failure(e: impl std::fmt::Display) -> SsmError {
    SsmError::Aws(AwsFailure {
        code: None,
        status: None,
        message: e.to_string(),
        network: false,
    })
}

fn millis(date: Option<&DateTime>) -> Option<i64> {
    date.and_then(|d| d.to_millis().ok())
}

fn kind(value: Option<&ParameterType>) -> String {
    value.map_or("String", ParameterType::as_str).to_owned()
}

fn tier(value: Option<&ParameterTier>) -> String {
    value.map_or("Standard", ParameterTier::as_str).to_owned()
}

fn parameter(p: &ParameterMetadata) -> Parameter {
    Parameter {
        name: p.name().unwrap_or_default().to_owned(),
        arn: p.arn().unwrap_or_default().to_owned(),
        kind: kind(p.r#type()),
        tier: tier(p.tier()),
        version: p.version(),
        description: p.description().filter(|d| !d.is_empty()).map(str::to_owned),
        last_modified_millis: millis(p.last_modified_date()),
        last_modified_by: p.last_modified_user().map(str::to_owned),
    }
}

#[async_trait]
impl ParameterStore for AwsParameterStore {
    async fn describe(&self, selection: Selection) -> Result<Vec<Parameter>, SsmError> {
        let ssm = self.ssm().await?;
        let filter = match selection {
            Selection::All => None,
            Selection::Named(name) => Some(("Name", "Equals", name)),
            Selection::Path { path, recursive } => {
                let option = if recursive { "Recursive" } else { "OneLevel" };
                Some(("Path", option, path))
            }
        };
        let filters = filter
            .map(|(key, option, value)| {
                ParameterStringFilter::builder()
                    .key(key)
                    .option(option)
                    .values(value)
                    .build()
                    .map(|f| vec![f])
                    .map_err(build_failure)
            })
            .transpose()?;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = ssm
                .describe_parameters()
                .set_parameter_filters(filters.clone())
                .max_results(50)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            all.extend(page.parameters().iter().map(parameter));
            token = page.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(all);
            }
        }
    }

    async fn tags(&self, name: &str) -> Result<Vec<Tag>, SsmError> {
        let out = self
            .ssm()
            .await?
            .list_tags_for_resource()
            .resource_type(ResourceTypeForTagging::Parameter)
            .resource_id(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .tag_list()
            .iter()
            .map(|t| Tag {
                key: t.key().to_owned(),
                value: t.value().to_owned(),
            })
            .collect())
    }

    async fn put(&self, parameter: PutParameter) -> Result<i64, SsmError> {
        let mut request = self
            .ssm()
            .await?
            .put_parameter()
            .name(parameter.name)
            .r#type(ParameterType::from(parameter.kind.as_str()))
            .tier(ParameterTier::from(parameter.tier.as_str()))
            .value(parameter.value)
            .set_description(parameter.description);
        if parameter.overwrite {
            request = request.overwrite(true);
        }
        for tag in parameter.tags {
            let tag = AwsTag::builder()
                .key(tag.key)
                .value(tag.value)
                .build()
                .map_err(build_failure)?;
            request = request.tags(tag);
        }
        Ok(request.send().await.map_err(aws_failure)?.version())
    }

    async fn delete(&self, name: &str) -> Result<(), SsmError> {
        self.ssm()
            .await?
            .delete_parameter()
            .name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_many(&self, names: &[String]) -> Result<(u64, Vec<String>), SsmError> {
        let ssm = self.ssm().await?;
        let (mut deleted, mut not_found) = (0u64, Vec::new());
        for batch in names.chunks(10) {
            let out = ssm
                .delete_parameters()
                .set_names(Some(batch.to_vec()))
                .send()
                .await
                .map_err(aws_failure)?;
            deleted += out.deleted_parameters().len() as u64;
            not_found.extend(out.invalid_parameters().iter().cloned());
        }
        Ok((deleted, not_found))
    }

    async fn value(&self, name: &str, decrypt: bool) -> Result<ParameterValue, SsmError> {
        let out = self
            .ssm()
            .await?
            .get_parameter()
            .name(name)
            .with_decryption(decrypt)
            .send()
            .await
            .map_err(aws_failure)?;
        let p = out.parameter().ok_or(SsmError::NotFound)?;
        Ok(ParameterValue {
            name: p.name().unwrap_or(name).to_owned(),
            kind: kind(p.r#type()),
            version: p.version(),
            value: p.value().unwrap_or_default().to_owned(),
        })
    }

    async fn history(&self, name: &str) -> Result<Vec<ParameterVersion>, SsmError> {
        let ssm = self.ssm().await?;
        let mut versions = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = ssm
                .get_parameter_history()
                .name(name)
                .max_results(50)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            versions.extend(page.parameters().iter().map(|p| ParameterVersion {
                kind: kind(p.r#type()),
                version: p.version(),
                value: p.value().unwrap_or_default().to_owned(),
                labels: p.labels().to_vec(),
                tier: tier(p.tier()),
                last_modified_millis: millis(p.last_modified_date()),
                last_modified_by: p.last_modified_user().map(str::to_owned),
            }));
            token = page.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(versions);
            }
        }
    }

    async fn label(
        &self,
        name: &str,
        version: i64,
        labels: &[String],
    ) -> Result<Vec<String>, SsmError> {
        let out = self
            .ssm()
            .await?
            .label_parameter_version()
            .name(name)
            .parameter_version(version)
            .set_labels(Some(labels.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.invalid_labels().to_vec())
    }

    async fn values_by_path(&self, path: &str) -> Result<Vec<(String, String)>, SsmError> {
        let ssm = self.ssm().await?;
        let mut entries = Vec::new();
        let mut token: Option<String> = None;
        loop {
            // 10 per page is the AWS maximum.
            let page = ssm
                .get_parameters_by_path()
                .path(path)
                .recursive(true)
                .with_decryption(true)
                .max_results(10)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            entries.extend(page.parameters().iter().map(|p| {
                (
                    p.name().unwrap_or_default().to_owned(),
                    p.value().unwrap_or_default().to_owned(),
                )
            }));
            token = page.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(entries);
            }
        }
    }
}
