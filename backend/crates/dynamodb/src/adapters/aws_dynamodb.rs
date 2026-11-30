use std::collections::{BTreeMap, HashMap};

use async_trait::async_trait;
use aws_sdk_dynamodb::types::{
    AttributeDefinition, AttributeValue, BillingMode, CreateGlobalSecondaryIndexAction,
    DeleteGlobalSecondaryIndexAction, DeleteRequest, GlobalSecondaryIndexUpdate, KeySchemaElement,
    KeyType as SdkKeyType, Projection, ProjectionType, ScalarAttributeType, Select,
    StreamSpecification, StreamViewType, TableDescription, TimeToLiveSpecification, WriteRequest,
};
use aws_smithy_types::{Blob, base64, date_time::Format};
use shared::aws::{AwsClients, aws_failure};

use crate::{
    domain::{
        AttrValue, IndexSummary, Item, ItemsPage, KeyAttribute, KeyType, NewIndex, QueryRequest,
        StatementResult, StreamView, TableDetails, TimeToLive,
    },
    error::DynamoDbError,
    ports::out::TableStore,
};

/// [`TableStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsTableStore {
    aws: AwsClients,
}

impl AwsTableStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn db(&self) -> Result<aws_sdk_dynamodb::Client, DynamoDbError> {
        Ok(self.aws.get().await?.dynamodb)
    }
}

fn to_sdk(value: AttrValue) -> Result<AttributeValue, DynamoDbError> {
    let blob = |s: String| {
        base64::decode(&s)
            .map(Blob::new)
            .map_err(|_| DynamoDbError::Invalid("A binary value is not valid base64".into()))
    };
    Ok(match value {
        AttrValue::S(s) => AttributeValue::S(s),
        AttrValue::N(n) => AttributeValue::N(n),
        AttrValue::B(b) => AttributeValue::B(blob(b)?),
        AttrValue::Bool(b) => AttributeValue::Bool(b),
        AttrValue::Null(b) => AttributeValue::Null(b),
        AttrValue::Ss(v) => AttributeValue::Ss(v),
        AttrValue::Ns(v) => AttributeValue::Ns(v),
        AttrValue::Bs(v) => AttributeValue::Bs(v.into_iter().map(blob).collect::<Result<_, _>>()?),
        AttrValue::L(v) => AttributeValue::L(v.into_iter().map(to_sdk).collect::<Result<_, _>>()?),
        AttrValue::M(m) => AttributeValue::M(item_to_sdk(m)?),
    })
}

fn item_to_sdk(item: Item) -> Result<HashMap<String, AttributeValue>, DynamoDbError> {
    item.into_iter().map(|(k, v)| Ok((k, to_sdk(v)?))).collect()
}

fn from_sdk(value: &AttributeValue) -> AttrValue {
    match value {
        AttributeValue::S(s) => AttrValue::S(s.clone()),
        AttributeValue::N(n) => AttrValue::N(n.clone()),
        AttributeValue::B(b) => AttrValue::B(base64::encode(b.as_ref())),
        AttributeValue::Bool(b) => AttrValue::Bool(*b),
        AttributeValue::Ss(v) => AttrValue::Ss(v.clone()),
        AttributeValue::Ns(v) => AttrValue::Ns(v.clone()),
        AttributeValue::Bs(v) => {
            AttrValue::Bs(v.iter().map(|b| base64::encode(b.as_ref())).collect())
        }
        AttributeValue::L(v) => AttrValue::L(v.iter().map(from_sdk).collect()),
        AttributeValue::M(m) => AttrValue::M(item_from_sdk(m)),
        _ => AttrValue::Null(true),
    }
}

fn item_from_sdk(item: &HashMap<String, AttributeValue>) -> Item {
    item.iter()
        .map(|(k, v)| (k.clone(), from_sdk(v)))
        .collect::<BTreeMap<_, _>>()
}

fn key_attr(
    schema: &[KeySchemaElement],
    defs: &[AttributeDefinition],
    role: SdkKeyType,
) -> Option<KeyAttribute> {
    let element = schema.iter().find(|k| k.key_type() == &role)?;
    let name = element.attribute_name().to_owned();
    let kind = match defs
        .iter()
        .find(|d| d.attribute_name() == name)
        .map(|d| d.attribute_type())
    {
        Some(ScalarAttributeType::N) => KeyType::N,
        Some(ScalarAttributeType::B) => KeyType::B,
        _ => KeyType::S,
    };
    Some(KeyAttribute { name, kind })
}

fn unknown_key() -> KeyAttribute {
    KeyAttribute {
        name: "?".into(),
        kind: KeyType::S,
    }
}

fn details(t: &TableDescription) -> TableDetails {
    let defs = t.attribute_definitions();
    let mut indexes: Vec<IndexSummary> = t
        .global_secondary_indexes()
        .iter()
        .map(|g| IndexSummary {
            name: g.index_name().unwrap_or_default().to_owned(),
            global: true,
            status: g.index_status().map(|s| s.as_str().to_owned()),
            partition_key: key_attr(g.key_schema(), defs, SdkKeyType::Hash)
                .unwrap_or_else(unknown_key),
            sort_key: key_attr(g.key_schema(), defs, SdkKeyType::Range),
            projection: g
                .projection()
                .and_then(|p| p.projection_type())
                .map(|p| p.as_str().to_owned())
                .unwrap_or_else(|| "ALL".into()),
        })
        .collect();
    indexes.extend(t.local_secondary_indexes().iter().map(|l| {
        IndexSummary {
            name: l.index_name().unwrap_or_default().to_owned(),
            global: false,
            status: None,
            partition_key: key_attr(l.key_schema(), defs, SdkKeyType::Hash)
                .unwrap_or_else(unknown_key),
            sort_key: key_attr(l.key_schema(), defs, SdkKeyType::Range),
            projection: l
                .projection()
                .and_then(|p| p.projection_type())
                .map(|p| p.as_str().to_owned())
                .unwrap_or_else(|| "ALL".into()),
        }
    }));
    let provisioned = t
        .provisioned_throughput()
        .and_then(|p| p.read_capacity_units())
        .unwrap_or(0)
        > 0;
    TableDetails {
        name: t.table_name().unwrap_or_default().to_owned(),
        status: t
            .table_status()
            .map(|s| s.as_str().to_owned())
            .unwrap_or_else(|| "UNKNOWN".into()),
        partition_key: key_attr(t.key_schema(), defs, SdkKeyType::Hash).unwrap_or_else(unknown_key),
        sort_key: key_attr(t.key_schema(), defs, SdkKeyType::Range),
        billing_mode: t
            .billing_mode_summary()
            .and_then(|b| b.billing_mode())
            .map(|b| b.as_str().to_owned())
            .unwrap_or_else(|| {
                if provisioned {
                    "PROVISIONED".into()
                } else {
                    "PAY_PER_REQUEST".into()
                }
            }),
        created_at: t
            .creation_date_time()
            .and_then(|d| d.fmt(Format::DateTime).ok()),
        arn: t.table_arn().map(str::to_owned),
        indexes,
        stream_enabled: t
            .stream_specification()
            .map(|s| s.stream_enabled())
            .unwrap_or(false),
        stream_view_type: t
            .stream_specification()
            .and_then(|s| s.stream_view_type())
            .map(|v| v.as_str().to_owned()),
        deletion_protection: t.deletion_protection_enabled().unwrap_or(false),
    }
}

fn page(
    items: &[HashMap<String, AttributeValue>],
    count: i32,
    scanned: i32,
    last: Option<&HashMap<String, AttributeValue>>,
) -> ItemsPage {
    ItemsPage {
        items: items.iter().map(item_from_sdk).collect(),
        count,
        scanned_count: scanned,
        last_key: last.map(item_from_sdk),
    }
}

fn scalar(kind: KeyType) -> ScalarAttributeType {
    match kind {
        KeyType::S => ScalarAttributeType::S,
        KeyType::N => ScalarAttributeType::N,
        KeyType::B => ScalarAttributeType::B,
    }
}

fn invalid(e: impl std::fmt::Display) -> DynamoDbError {
    DynamoDbError::Invalid(e.to_string())
}

#[async_trait]
impl TableStore for AwsTableStore {
    async fn list_table_names(&self) -> Result<Vec<String>, DynamoDbError> {
        let db = self.db().await?;
        let mut names = Vec::new();
        let mut start: Option<String> = None;
        loop {
            let out = db
                .list_tables()
                .set_exclusive_start_table_name(start.clone())
                .limit(100)
                .send()
                .await
                .map_err(aws_failure)?;
            names.extend(out.table_names().iter().cloned());
            start = out.last_evaluated_table_name().map(str::to_owned);
            if start.is_none() {
                return Ok(names);
            }
        }
    }

    async fn describe(&self, table: &str) -> Result<TableDetails, DynamoDbError> {
        let out = self
            .db()
            .await?
            .describe_table()
            .table_name(table)
            .send()
            .await
            .map_err(aws_failure)?;
        out.table()
            .map(details)
            .ok_or_else(|| DynamoDbError::Invalid("The table has no description".into()))
    }

    async fn create(
        &self,
        table: &str,
        partition_key: &KeyAttribute,
        sort_key: Option<&KeyAttribute>,
    ) -> Result<(), DynamoDbError> {
        let mut request = self
            .db()
            .await?
            .create_table()
            .table_name(table)
            .billing_mode(BillingMode::PayPerRequest);
        for (key, role) in std::iter::once((partition_key, SdkKeyType::Hash))
            .chain(sort_key.map(|k| (k, SdkKeyType::Range)))
        {
            request = request
                .attribute_definitions(
                    AttributeDefinition::builder()
                        .attribute_name(&key.name)
                        .attribute_type(scalar(key.kind))
                        .build()
                        .map_err(invalid)?,
                )
                .key_schema(
                    KeySchemaElement::builder()
                        .attribute_name(&key.name)
                        .key_type(role)
                        .build()
                        .map_err(invalid)?,
                );
        }
        request.send().await.map_err(aws_failure)?;
        Ok(())
    }

    async fn delete(&self, table: &str) -> Result<(), DynamoDbError> {
        self.db()
            .await?
            .delete_table()
            .table_name(table)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn count(&self, table: &str) -> Result<u64, DynamoDbError> {
        let db = self.db().await?;
        let mut count = 0u64;
        let mut start: Option<HashMap<String, AttributeValue>> = None;
        loop {
            let out = db
                .scan()
                .table_name(table)
                .select(Select::Count)
                .set_exclusive_start_key(start.clone())
                .send()
                .await
                .map_err(aws_failure)?;
            count += out.count().max(0) as u64;
            start = out.last_evaluated_key().cloned();
            if start.is_none() {
                return Ok(count);
            }
        }
    }

    async fn scan(
        &self,
        table: &str,
        index_name: Option<String>,
        limit: i32,
        start_key: Option<Item>,
    ) -> Result<ItemsPage, DynamoDbError> {
        let start = start_key.map(item_to_sdk).transpose()?;
        let out = self
            .db()
            .await?
            .scan()
            .table_name(table)
            .set_index_name(index_name)
            .limit(limit)
            .set_exclusive_start_key(start)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(page(
            out.items(),
            out.count(),
            out.scanned_count(),
            out.last_evaluated_key(),
        ))
    }

    async fn query(&self, table: &str, request: QueryRequest) -> Result<ItemsPage, DynamoDbError> {
        let names: HashMap<String, String> = request.condition.names.into_iter().collect();
        let values = request
            .condition
            .values
            .into_iter()
            .map(|(k, v)| Ok((k, to_sdk(v)?)))
            .collect::<Result<HashMap<_, _>, DynamoDbError>>()?;
        let start = request.start_key.map(item_to_sdk).transpose()?;
        let out = self
            .db()
            .await?
            .query()
            .table_name(table)
            .set_index_name(request.index_name)
            .key_condition_expression(request.condition.expression)
            .set_expression_attribute_names(Some(names))
            .set_expression_attribute_values(Some(values))
            .scan_index_forward(!request.descending)
            .limit(request.limit)
            .set_exclusive_start_key(start)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(page(
            out.items(),
            out.count(),
            out.scanned_count(),
            out.last_evaluated_key(),
        ))
    }

    async fn put(&self, table: &str, item: Item) -> Result<(), DynamoDbError> {
        self.db()
            .await?
            .put_item()
            .table_name(table)
            .set_item(Some(item_to_sdk(item)?))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_keys(&self, table: &str, keys: Vec<Item>) -> Result<u64, DynamoDbError> {
        let db = self.db().await?;
        let mut deleted = 0u64;
        for batch in keys.chunks(25) {
            let mut requests = batch
                .iter()
                .map(|key| {
                    let delete = DeleteRequest::builder()
                        .set_key(Some(item_to_sdk(key.clone())?))
                        .build()
                        .map_err(invalid)?;
                    Ok(WriteRequest::builder().delete_request(delete).build())
                })
                .collect::<Result<Vec<_>, DynamoDbError>>()?;
            // Retry unprocessed keys a few times, as BatchWriteItem may return some.
            for _ in 0..3 {
                if requests.is_empty() {
                    break;
                }
                let sent = requests.len() as u64;
                let out = db
                    .batch_write_item()
                    .request_items(table, requests.clone())
                    .send()
                    .await
                    .map_err(aws_failure)?;
                requests = out
                    .unprocessed_items()
                    .and_then(|u| u.get(table))
                    .cloned()
                    .unwrap_or_default();
                deleted += sent - requests.len() as u64;
            }
        }
        Ok(deleted)
    }

    /// One index at a time: the table is UPDATING until it is built.
    async fn create_index(&self, table: &str, index: &NewIndex) -> Result<(), DynamoDbError> {
        let mut request = self.db().await?.update_table().table_name(table);
        let mut create = CreateGlobalSecondaryIndexAction::builder().index_name(&index.name);
        for (key, role) in std::iter::once((&index.partition_key, SdkKeyType::Hash))
            .chain(index.sort_key.as_ref().map(|k| (k, SdkKeyType::Range)))
        {
            request = request.attribute_definitions(
                AttributeDefinition::builder()
                    .attribute_name(&key.name)
                    .attribute_type(scalar(key.kind))
                    .build()
                    .map_err(invalid)?,
            );
            create = create.key_schema(
                KeySchemaElement::builder()
                    .attribute_name(&key.name)
                    .key_type(role)
                    .build()
                    .map_err(invalid)?,
            );
        }
        let projection = if index.keys_only {
            ProjectionType::KeysOnly
        } else {
            ProjectionType::All
        };
        let create = create
            .projection(Projection::builder().projection_type(projection).build())
            .build()
            .map_err(invalid)?;
        request
            .global_secondary_index_updates(
                GlobalSecondaryIndexUpdate::builder().create(create).build(),
            )
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_index(&self, table: &str, name: &str) -> Result<(), DynamoDbError> {
        let delete = DeleteGlobalSecondaryIndexAction::builder()
            .index_name(name)
            .build()
            .map_err(invalid)?;
        self.db()
            .await?
            .update_table()
            .table_name(table)
            .global_secondary_index_updates(
                GlobalSecondaryIndexUpdate::builder().delete(delete).build(),
            )
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn ttl(&self, table: &str) -> Result<TimeToLive, DynamoDbError> {
        let out = self
            .db()
            .await?
            .describe_time_to_live()
            .table_name(table)
            .send()
            .await
            .map_err(aws_failure)?;
        let ttl = out.time_to_live_description();
        Ok(TimeToLive {
            status: ttl
                .and_then(|t| t.time_to_live_status())
                .map_or("DISABLED", |s| s.as_str())
                .to_owned(),
            attribute: ttl.and_then(|t| t.attribute_name()).map(str::to_owned),
        })
    }

    async fn set_ttl(
        &self,
        table: &str,
        enabled: bool,
        attribute: &str,
    ) -> Result<(), DynamoDbError> {
        let spec = TimeToLiveSpecification::builder()
            .enabled(enabled)
            .attribute_name(attribute)
            .build()
            .map_err(invalid)?;
        self.db()
            .await?
            .update_time_to_live()
            .table_name(table)
            .time_to_live_specification(spec)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn set_stream(&self, table: &str, view: Option<StreamView>) -> Result<(), DynamoDbError> {
        let view = view.map(|v| match v {
            StreamView::KeysOnly => StreamViewType::KeysOnly,
            StreamView::NewImage => StreamViewType::NewImage,
            StreamView::OldImage => StreamViewType::OldImage,
            StreamView::NewAndOldImages => StreamViewType::NewAndOldImages,
        });
        let spec = StreamSpecification::builder()
            .stream_enabled(view.is_some())
            .set_stream_view_type(view)
            .build()
            .map_err(invalid)?;
        self.db()
            .await?
            .update_table()
            .table_name(table)
            .stream_specification(spec)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn set_protection(&self, table: &str, enabled: bool) -> Result<(), DynamoDbError> {
        self.db()
            .await?
            .update_table()
            .table_name(table)
            .deletion_protection_enabled(enabled)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn execute(
        &self,
        statement: &str,
        limit: i32,
        next_token: Option<String>,
    ) -> Result<StatementResult, DynamoDbError> {
        let out = self
            .db()
            .await?
            .execute_statement()
            .statement(statement)
            .limit(limit)
            .set_next_token(next_token)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(StatementResult {
            items: out.items().iter().map(item_from_sdk).collect(),
            next_token: out.next_token().map(str::to_owned),
        })
    }
}
