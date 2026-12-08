//! The ports on the AWS SDK pointed at the emulator.

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use aws_sdk_glue::types::{Column, DatabaseInput, Table};
use aws_sdk_s3::types::{Delete, ObjectIdentifier};
use aws_smithy_runtime_api::{
    box_error::BoxError,
    client::{
        interceptors::{Intercept, context::AfterDeserializationInterceptorContextRef},
        runtime_components::RuntimeComponents,
    },
};
use aws_smithy_types::config_bag::ConfigBag;
use cloudtrail::adapters::{millis, unbuilt};
use serde_json::Value;
use shared::aws::{AwsClients, Clients, aws_failure};
use stepfunctions::domain::json::parse;

use crate::{
    domain::{ColumnRecord, DatabaseRecord, ObjectRecord, PartitionRecord, TableRecord},
    ports::out::{CatalogStore, FileStore, Page, R},
};

fn owned(v: Option<&str>) -> Option<String> {
    v.map(str::to_owned)
}

async fn clients(aws: &AwsClients) -> R<Clients> {
    Ok(aws.get().await?)
}

/// Keeps the body of the response it saw. The SDK reads a map into a `HashMap`, which loses the
/// order the emulator sent; the console iterates it in that order (TBLPROPERTIES in a table's DDL).
#[derive(Debug, Clone, Default)]
pub struct RawBody(Arc<Mutex<Option<Vec<u8>>>>);

impl RawBody {
    /// The body, parsed as `JSON.parse` does (integer keys first).
    pub fn json(&self) -> Option<Value> {
        let bytes = self.0.lock().ok()?.clone()?;
        parse(&String::from_utf8_lossy(&bytes)).ok()
    }
}

impl Intercept for RawBody {
    fn name(&self) -> &'static str {
        "RawBody"
    }

    fn read_after_deserialization(
        &self,
        context: &AfterDeserializationInterceptorContextRef<'_>,
        _components: &RuntimeComponents,
        _cfg: &mut ConfigBag,
    ) -> Result<(), BoxError> {
        if let (Some(bytes), Ok(mut slot)) = (context.response().body().bytes(), self.0.lock()) {
            *slot = Some(bytes.to_vec());
        }
        Ok(())
    }
}

/// A map of strings from the raw JSON, in its order; None when it isn't there.
fn ordered(map: Option<&Value>) -> Option<Vec<(String, String)>> {
    let Value::Object(m) = map? else {
        return None;
    };
    Some(
        m.iter()
            .map(|(k, v)| (k.clone(), v.as_str().unwrap_or_default().to_owned()))
            .collect(),
    )
}

fn column_of(c: &Column) -> ColumnRecord {
    ColumnRecord {
        name: c.name().to_owned(),
        kind: owned(c.r#type()),
        comment: owned(c.comment()),
    }
}

/// A table, with its parameters in the order of `raw` (the table's JSON) when it has them.
fn table_of(t: &Table, raw: Option<&Value>) -> TableRecord {
    let sd = t.storage_descriptor();
    let serde = sd.and_then(|s| s.serde_info());
    let parameters = ordered(raw.and_then(|r| r.get("Parameters"))).unwrap_or_else(|| {
        let mut all: Vec<(String, String)> = t
            .parameters()
            .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
            .unwrap_or_default();
        all.sort();
        all
    });
    TableRecord {
        name: t.name().to_owned(),
        table_type: owned(t.table_type()),
        has_storage: sd.is_some(),
        location: owned(sd.and_then(|s| s.location())),
        columns: sd
            .map(|s| s.columns().iter().map(column_of).collect())
            .unwrap_or_default(),
        serde_library: owned(serde.and_then(|s| s.serialization_library())),
        field_delim: serde
            .and_then(|s| s.parameters())
            .and_then(|p| p.get("field.delim"))
            .cloned(),
        input_format: owned(sd.and_then(|s| s.input_format())),
        compressed: sd.is_some_and(|s| s.compressed()),
        partition_keys: t.partition_keys().iter().map(column_of).collect(),
        parameters,
        created_ms: t.create_time().map(millis),
    }
}

/// [`CatalogStore`] on Glue.
pub struct AwsCatalogStore {
    aws: AwsClients,
}

impl AwsCatalogStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl CatalogStore for AwsCatalogStore {
    async fn databases(&self, token: Option<String>) -> R<Page<DatabaseRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .glue
            .get_databases()
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        let found = out
            .database_list()
            .iter()
            .map(|d| DatabaseRecord {
                name: d.name().to_owned(),
                description: owned(d.description()),
                location: owned(d.location_uri()),
                created_ms: d.create_time().map(millis),
            })
            .collect();
        Ok((found, owned(out.next_token())))
    }

    async fn tables(&self, database: &str, token: Option<String>) -> R<Page<TableRecord>> {
        let c = clients(&self.aws).await?;
        let raw = RawBody::default();
        let out = c
            .glue
            .get_tables()
            .database_name(database)
            .set_next_token(token)
            .customize()
            .interceptor(raw.clone())
            .send()
            .await
            .map_err(aws_failure)?;
        let body = raw.json();
        let list = body.as_ref().and_then(|b| b.get("TableList"));
        let found = out
            .table_list()
            .iter()
            .enumerate()
            .map(|(i, t)| table_of(t, list.and_then(|l| l.get(i))))
            .collect();
        Ok((found, owned(out.next_token())))
    }

    async fn table(&self, database: &str, name: &str) -> R<Option<TableRecord>> {
        let c = clients(&self.aws).await?;
        let raw = RawBody::default();
        let out = c
            .glue
            .get_table()
            .database_name(database)
            .name(name)
            .customize()
            .interceptor(raw.clone())
            .send()
            .await
            .map_err(aws_failure)?;
        let body = raw.json();
        Ok(out
            .table()
            .map(|t| table_of(t, body.as_ref().and_then(|b| b.get("Table")))))
    }

    async fn partitions(
        &self,
        database: &str,
        table: &str,
        token: Option<String>,
    ) -> R<Page<PartitionRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .glue
            .get_partitions()
            .database_name(database)
            .table_name(table)
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        let found = out
            .partitions()
            .iter()
            .map(|p| PartitionRecord {
                values: p.values().to_vec(),
                location: owned(p.storage_descriptor().and_then(|s| s.location())),
                created_ms: p.creation_time().map(millis),
            })
            .collect();
        Ok((found, owned(out.next_token())))
    }

    async fn create_database(&self, name: &str, description: Option<&str>) -> R<()> {
        let c = clients(&self.aws).await?;
        let input = DatabaseInput::builder()
            .name(name)
            .set_description(owned(description))
            .build()
            .map_err(unbuilt)?;
        c.glue
            .create_database()
            .database_input(input)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_database(&self, name: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.glue
            .delete_database()
            .name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_table(&self, database: &str, name: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.glue
            .delete_table()
            .database_name(database)
            .name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}

/// [`FileStore`] on S3.
pub struct AwsFileStore {
    aws: AwsClients,
}

impl AwsFileStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl FileStore for AwsFileStore {
    async fn objects(
        &self,
        bucket: &str,
        prefix: &str,
        token: Option<String>,
    ) -> R<Page<ObjectRecord>> {
        let c = clients(&self.aws).await?;
        let page =
            c.s3.list_objects_v2()
                .bucket(bucket)
                .set_prefix((!prefix.is_empty()).then(|| prefix.to_owned()))
                .set_continuation_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
        let found = page
            .contents()
            .iter()
            .map(|o| ObjectRecord {
                key: o.key().unwrap_or_default().to_owned(),
                size: o.size().unwrap_or(0),
                modified_ms: o.last_modified().map(millis),
            })
            .collect();
        let next = if page.is_truncated() == Some(true) {
            owned(page.next_continuation_token())
        } else {
            None
        };
        Ok((found, next))
    }

    async fn head_text(&self, bucket: &str, key: &str) -> R<String> {
        let c = clients(&self.aws).await?;
        let out =
            c.s3.get_object()
                .bucket(bucket)
                .key(key)
                .range("bytes=0-1023")
                .send()
                .await
                .map_err(aws_failure)?;
        let bytes = out.body.collect().await.map_err(unbuilt)?.into_bytes();
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    async fn delete(&self, bucket: &str, keys: &[String]) -> R<()> {
        let c = clients(&self.aws).await?;
        let objects = keys
            .iter()
            .map(|k| ObjectIdentifier::builder().key(k).build().map_err(unbuilt))
            .collect::<Result<Vec<_>, _>>()?;
        let delete = Delete::builder()
            .set_objects(Some(objects))
            .quiet(true)
            .build()
            .map_err(unbuilt)?;
        c.s3.delete_objects()
            .bucket(bucket)
            .delete(delete)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}
