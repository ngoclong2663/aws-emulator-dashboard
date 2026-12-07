use async_trait::async_trait;
use aws_sdk_kms::{
    primitives::{Blob, DateTime},
    types::{DataKeySpec, KeyMetadata as AwsKeyMetadata},
};
use futures::future::try_join_all;
use shared::aws::{AwsClients, Clients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        Alias, Context, Grant, KeyMetadata, KeyUser, Reported, Rotation, RotationStatus, Service,
        Tag, rules::encode_component as enc,
    },
    error::KmsError,
    ports::out::KeyStore,
};

type R<T> = Result<T, KmsError>;

/// [`KeyStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsKeyStore {
    aws: AwsClients,
}

impl AwsKeyStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn iso(date: Option<&DateTime>) -> Option<String> {
    date.map(|d| iso_from_nanos(d.as_nanos()))
}

fn context(c: &Context) -> Option<Context> {
    (!c.is_empty()).then(|| c.clone())
}

fn metadata(m: &AwsKeyMetadata) -> KeyMetadata {
    KeyMetadata {
        key_id: m.key_id().to_owned(),
        arn: owned(m.arn()),
        description: owned(m.description()),
        state: owned(m.key_state().map(|s| s.as_str())),
        manager: owned(m.key_manager().map(|s| s.as_str())),
        spec: owned(m.key_spec().map(|s| s.as_str())),
        usage: owned(m.key_usage().map(|s| s.as_str())),
        origin: owned(m.origin().map(|s| s.as_str())),
        multi_region: m.multi_region().unwrap_or(false),
        created_at: iso(m.creation_date()),
        deletion_date: iso(m.deletion_date()),
        encryption_algorithms: m
            .encryption_algorithms()
            .iter()
            .map(|a| a.as_str().to_owned())
            .collect(),
        signing_algorithms: m
            .signing_algorithms()
            .iter()
            .map(|a| a.as_str().to_owned())
            .collect(),
    }
}

/// Every page of a KMS list: `Truncated` and `NextMarker`.
macro_rules! kms_pages {
    ($request:expr, $items:ident) => {{
        let request = $request;
        let mut all = Vec::new();
        let mut marker: Option<String> = None;
        loop {
            let out = request
                .clone()
                .set_marker(marker)
                .send()
                .await
                .map_err(aws_failure)?;
            all.extend(out.$items().iter().cloned());
            marker = out
                .truncated()
                .then(|| out.next_marker().map(str::to_owned))
                .flatten();
            if marker.is_none() {
                break all;
            }
        }
    }};
}

/// Every page of a call with an SDK paginator.
macro_rules! paginated {
    ($request:expr) => {
        $request
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

fn user(
    service: Service,
    kind: &str,
    name: String,
    href: Option<String>,
    key: Option<String>,
) -> Reported {
    Reported {
        user: KeyUser {
            service: service.label().to_owned(),
            kind: kind.to_owned(),
            name,
            href,
        },
        key,
    }
}

async fn buckets(c: &Clients) -> R<Vec<Reported>> {
    let out = c.s3.list_buckets().send().await.map_err(aws_failure)?;
    let found = out.buckets().iter().map(|b| async move {
        let name = owned(b.name());
        let Ok(e) = c.s3.get_bucket_encryption().bucket(&name).send().await else {
            return None;
        };
        let rules = e.server_side_encryption_configuration().map(|s| s.rules());
        let default = rules
            .unwrap_or_default()
            .iter()
            .filter_map(|r| r.apply_server_side_encryption_by_default())
            .find(|d| d.sse_algorithm().as_str().starts_with("aws:kms"))?;
        let key = default
            .kms_master_key_id()
            .unwrap_or("alias/aws/s3")
            .to_owned();
        let href = format!("/s3/{}", enc(&name));
        Some(user(Service::S3, "Bucket", name, Some(href), Some(key)))
    });
    Ok(futures::future::join_all(found)
        .await
        .into_iter()
        .flatten()
        .collect())
}

async fn queues(c: &Clients) -> R<Vec<Reported>> {
    let pages = paginated!(c.sqs.list_queues());
    let urls: Vec<String> = pages
        .iter()
        .flat_map(|p| p.queue_urls().iter().cloned())
        .collect();
    try_join_all(urls.into_iter().map(|url| async move {
        let name = QueueAttribute::KmsMasterKeyId;
        let call = c
            .sqs
            .get_queue_attributes()
            .queue_url(&url)
            .attribute_names(name.clone());
        let out = call.send().await.map_err(aws_failure)?;
        let key = out.attributes().and_then(|a| a.get(&name)).cloned();
        let queue = url.rsplit('/').next().unwrap_or(&url).to_owned();
        let href = format!("/sqs/{}", enc(&queue));
        Ok(user(Service::Sqs, "Queue", queue, Some(href), key))
    }))
    .await
}

use aws_sdk_sqs::types::QueueAttributeName as QueueAttribute;

async fn tables(c: &Clients) -> R<Vec<Reported>> {
    let pages = paginated!(c.dynamodb.list_tables());
    let names: Vec<String> = pages
        .iter()
        .flat_map(|p| p.table_names().iter().cloned())
        .collect();
    let found = try_join_all(names.into_iter().map(|name| async move {
        let out = c.dynamodb.describe_table().table_name(&name).send().await;
        let out = out.map_err(aws_failure)?;
        let sse = out.table().and_then(|t| t.sse_description());
        let kms = sse.and_then(|s| s.sse_type()).map(|t| t.as_str()) == Some("KMS");
        Ok::<_, KmsError>(kms.then(|| {
            let key = sse
                .and_then(|s| s.kms_master_key_arn())
                .unwrap_or("alias/aws/dynamodb");
            let href = format!("/dynamodb/{}", enc(&name));
            user(
                Service::DynamoDb,
                "Table",
                name.clone(),
                Some(href),
                Some(key.to_owned()),
            )
        }))
    }))
    .await?;
    Ok(found.into_iter().flatten().collect())
}

async fn secrets(c: &Clients) -> R<Vec<Reported>> {
    let pages = paginated!(c.secrets.list_secrets());
    Ok(pages
        .iter()
        .flat_map(|p| p.secret_list())
        .map(|s| {
            let key = s
                .kms_key_id()
                .unwrap_or("alias/aws/secretsmanager")
                .to_owned();
            let href = format!("/secrets/secret?id={}", enc(s.arn().unwrap_or_default()));
            user(
                Service::SecretsManager,
                "Secret",
                owned(s.name()),
                Some(href),
                Some(key),
            )
        })
        .collect())
}

async fn parameters(c: &Clients) -> R<Vec<Reported>> {
    let pages = paginated!(c.ssm.describe_parameters());
    Ok(pages
        .iter()
        .flat_map(|p| p.parameters())
        .filter(|p| p.r#type().map(|t| t.as_str()) == Some("SecureString"))
        .map(|p| {
            let key = p.key_id().unwrap_or("alias/aws/ssm").to_owned();
            let name = owned(p.name());
            let href = format!("/ssm/parameter?name={}", enc(&name));
            let kind = "SecureString parameter";
            user(Service::ParameterStore, kind, name, Some(href), Some(key))
        })
        .collect())
}

async fn databases(c: &Clients) -> R<Vec<Reported>> {
    let (instances, clusters) = tokio::try_join!(
        async { Ok::<_, KmsError>(paginated!(c.rds.describe_db_instances())) },
        async { Ok::<_, KmsError>(paginated!(c.rds.describe_db_clusters())) },
    )?;
    let instances = instances
        .iter()
        .flat_map(|p| p.db_instances())
        .filter(|i| i.storage_encrypted() == Some(true))
        .map(|i| {
            let name = owned(i.db_instance_identifier());
            let href = format!("/rds/databases/instance/{}", enc(&name));
            let key = i.kms_key_id().map(str::to_owned);
            user(Service::Rds, "Database", name, Some(href), key)
        });
    let clusters = clusters
        .iter()
        .flat_map(|p| p.db_clusters())
        .filter(|cl| cl.storage_encrypted() == Some(true))
        .map(|cl| {
            let name = owned(cl.db_cluster_identifier());
            let href = format!("/rds/databases/cluster/{}", enc(&name));
            let key = cl.kms_key_id().map(str::to_owned);
            user(Service::Rds, "Cluster", name, Some(href), key)
        });
    Ok(instances.chain(clusters).collect())
}

async fn file_systems(c: &Clients) -> R<Vec<Reported>> {
    let pages = paginated!(c.efs.describe_file_systems());
    Ok(pages
        .iter()
        .flat_map(|p| p.file_systems())
        .filter(|f| f.encrypted() == Some(true))
        .map(|f| {
            let id = f.file_system_id();
            let name = match f.name().filter(|n| !n.is_empty()) {
                Some(n) => format!("{n} ({id})"),
                None => id.to_owned(),
            };
            let key = f.kms_key_id().map(str::to_owned);
            user(Service::Efs, "File system", name, None, key)
        })
        .collect())
}

async fn streams(c: &Clients) -> R<Vec<Reported>> {
    let mut names = Vec::new();
    let mut token: Option<String> = None;
    loop {
        let call = c.kinesis.list_streams().set_next_token(token);
        let out = call.send().await.map_err(aws_failure)?;
        names.extend(
            out.stream_summaries()
                .iter()
                .map(|s| s.stream_name().to_owned()),
        );
        token = out
            .has_more_streams()
            .then(|| out.next_token().map(str::to_owned))
            .flatten();
        if token.is_none() {
            break;
        }
    }
    let found = try_join_all(
        names
            .into_iter()
            .filter(|n| !n.is_empty())
            .map(|name| async move {
                let call = c.kinesis.describe_stream_summary().stream_name(&name);
                let out = call.send().await.map_err(aws_failure)?;
                let s = out.stream_description_summary();
                let kms = s.and_then(|s| s.encryption_type()).map(|e| e.as_str()) == Some("KMS");
                Ok::<_, KmsError>(kms.then(|| {
                    let key = s.and_then(|s| s.key_id()).map(str::to_owned);
                    let href = format!("/kinesis/stream?name={}", enc(&name));
                    user(
                        Service::Kinesis,
                        "Data stream",
                        name.clone(),
                        Some(href),
                        key,
                    )
                }))
            }),
    )
    .await?;
    Ok(found.into_iter().flatten().collect())
}

async fn topics(c: &Clients) -> R<Vec<Reported>> {
    let mut arns = Vec::new();
    let mut token: Option<String> = None;
    loop {
        let out = c
            .sns
            .list_topics()
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        arns.extend(out.topics().iter().map(|t| owned(t.topic_arn())));
        token = out.next_token().map(str::to_owned);
        if token.is_none() {
            break;
        }
    }
    try_join_all(
        arns.into_iter()
            .filter(|a| !a.is_empty())
            .map(|arn| async move {
                let out = c.sns.get_topic_attributes().topic_arn(&arn).send().await;
                let out = out.map_err(aws_failure)?;
                let key = out
                    .attributes()
                    .and_then(|a| a.get("KmsMasterKeyId"))
                    .cloned();
                let name = arn.rsplit(':').next().unwrap_or(&arn).to_owned();
                let href = format!("/sns/topic?arn={}", enc(&arn));
                Ok(user(Service::Sns, "Topic", name, Some(href), key))
            }),
    )
    .await
}

#[async_trait]
impl KeyStore for AwsKeyStore {
    async fn key_ids(&self) -> R<Vec<String>> {
        let aws = self.aws.get().await?;
        let keys = kms_pages!(aws.kms.list_keys(), keys);
        Ok(keys.iter().map(|k| owned(k.key_id())).collect())
    }

    async fn aliases(&self, key_id: Option<&str>) -> R<Vec<Alias>> {
        let aws = self.aws.get().await?;
        let call = aws.kms.list_aliases().set_key_id(key_id.map(str::to_owned));
        let found = kms_pages!(call, aliases);
        Ok(found
            .iter()
            .map(|a| Alias {
                name: owned(a.alias_name()),
                arn: owned(a.alias_arn()),
                target_key_id: a.target_key_id().map(str::to_owned),
            })
            .collect())
    }

    async fn describe(&self, id: &str) -> R<Option<KeyMetadata>> {
        let aws = self.aws.get().await?;
        let out = aws.kms.describe_key().key_id(id).send().await;
        let out = out.map_err(aws_failure)?;
        Ok(out
            .key_metadata()
            .map(metadata)
            .filter(|m| !m.key_id.is_empty()))
    }

    async fn rotation_status(&self, key_id: &str) -> Option<RotationStatus> {
        let aws = self.aws.get().await.ok()?;
        let call = aws.kms.get_key_rotation_status().key_id(key_id);
        let out = call.send().await.ok()?;
        Some(RotationStatus {
            enabled: out.key_rotation_enabled(),
            period_days: out.rotation_period_in_days().map(i64::from),
            next: iso(out.next_rotation_date()),
        })
    }

    async fn policy(&self, key_id: &str) -> Option<String> {
        let aws = self.aws.get().await.ok()?;
        let call = aws
            .kms
            .get_key_policy()
            .key_id(key_id)
            .policy_name("default");
        call.send().await.ok()?.policy().map(str::to_owned)
    }

    async fn rotations(&self, key_id: &str) -> Vec<Rotation> {
        let read = async {
            let aws = self.aws.get().await?;
            let found = kms_pages!(aws.kms.list_key_rotations().key_id(key_id), rotations);
            Ok::<_, KmsError>(
                found
                    .iter()
                    .map(|r| Rotation {
                        material_id: owned(r.key_material_id()),
                        date: iso(r.rotation_date()),
                        kind: owned(r.rotation_type().map(|t| t.as_str())),
                        state: owned(r.key_material_state().map(|s| s.as_str())),
                    })
                    .collect(),
            )
        };
        read.await.unwrap_or_default()
    }

    async fn grants(&self, key_id: &str) -> Vec<Grant> {
        let read = async {
            let aws = self.aws.get().await?;
            let found = kms_pages!(aws.kms.list_grants().key_id(key_id), grants);
            Ok::<_, KmsError>(
                found
                    .iter()
                    .map(|g| {
                        let mut operations: Vec<String> = g
                            .operations()
                            .iter()
                            .map(|o| o.as_str().to_owned())
                            .collect();
                        operations.sort();
                        Grant {
                            id: owned(g.grant_id()),
                            name: owned(g.name()),
                            grantee: owned(g.grantee_principal()),
                            operations,
                        }
                    })
                    .collect(),
            )
        };
        read.await.unwrap_or_default()
    }

    async fn tags(&self, key_id: &str) -> Vec<Tag> {
        let read = async {
            let aws = self.aws.get().await?;
            let found = kms_pages!(aws.kms.list_resource_tags().key_id(key_id), tags);
            Ok::<_, KmsError>(
                found
                    .iter()
                    .map(|t| Tag {
                        key: t.tag_key().to_owned(),
                        value: t.tag_value().to_owned(),
                    })
                    .collect(),
            )
        };
        read.await.unwrap_or_default()
    }

    async fn encrypt(&self, key: &str, plaintext: &[u8], c: &Context) -> R<(Vec<u8>, String)> {
        let aws = self.aws.get().await?;
        let call = aws
            .kms
            .encrypt()
            .key_id(key)
            .plaintext(Blob::new(plaintext))
            .set_encryption_context(context(c));
        let out = call.send().await.map_err(aws_failure)?;
        let blob = out.ciphertext_blob().map(|b| b.as_ref().to_vec());
        Ok((blob.unwrap_or_default(), owned(out.key_id())))
    }

    async fn decrypt(&self, ciphertext: &[u8], c: &Context) -> R<(Vec<u8>, String)> {
        let aws = self.aws.get().await?;
        let call = aws
            .kms
            .decrypt()
            .ciphertext_blob(Blob::new(ciphertext))
            .set_encryption_context(context(c));
        let out = call.send().await.map_err(aws_failure)?;
        let plain = out.plaintext().map(|b| b.as_ref().to_vec());
        Ok((plain.unwrap_or_default(), owned(out.key_id())))
    }

    async fn data_key(&self, key: &str, spec: &str, c: &Context) -> R<(Vec<u8>, Vec<u8>, String)> {
        let aws = self.aws.get().await?;
        let call = aws
            .kms
            .generate_data_key()
            .key_id(key)
            .key_spec(DataKeySpec::from(spec))
            .set_encryption_context(context(c));
        let out = call.send().await.map_err(aws_failure)?;
        let plain = out
            .plaintext()
            .map(|b| b.as_ref().to_vec())
            .unwrap_or_default();
        let blob = out
            .ciphertext_blob()
            .map(|b| b.as_ref().to_vec())
            .unwrap_or_default();
        Ok((plain, blob, owned(out.key_id())))
    }

    async fn set_enabled(&self, key_id: &str, enabled: bool) -> R<()> {
        let aws = self.aws.get().await?;
        if enabled {
            let call = aws.kms.enable_key().key_id(key_id);
            call.send().await.map_err(aws_failure)?;
        } else {
            let call = aws.kms.disable_key().key_id(key_id);
            call.send().await.map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn set_rotation(&self, key_id: &str, enabled: bool, period: Option<i64>) -> R<()> {
        let aws = self.aws.get().await?;
        if enabled {
            let period = period.map(|p| i32::try_from(p).unwrap_or(i32::MAX));
            let call = aws.kms.enable_key_rotation().key_id(key_id);
            call.set_rotation_period_in_days(period)
                .send()
                .await
                .map_err(aws_failure)?;
        } else {
            let call = aws.kms.disable_key_rotation().key_id(key_id);
            call.send().await.map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn rotate(&self, key_id: &str) -> R<()> {
        let aws = self.aws.get().await?;
        let call = aws.kms.rotate_key_on_demand().key_id(key_id);
        call.send().await.map_err(aws_failure)?;
        Ok(())
    }

    async fn schedule_deletion(&self, key_id: &str, days: i64) -> R<Option<String>> {
        let aws = self.aws.get().await?;
        let days = i32::try_from(days).unwrap_or(i32::MAX);
        let call = aws.kms.schedule_key_deletion().key_id(key_id);
        let out = call.pending_window_in_days(days).send().await;
        Ok(iso(out.map_err(aws_failure)?.deletion_date()))
    }

    async fn cancel_deletion(&self, key_id: &str) -> R<()> {
        let aws = self.aws.get().await?;
        let call = aws.kms.cancel_key_deletion().key_id(key_id);
        call.send().await.map_err(aws_failure)?;
        Ok(())
    }

    async fn reported(&self, service: Service) -> R<Vec<Reported>> {
        let c = self.aws.get().await?;
        match service {
            Service::S3 => buckets(&c).await,
            Service::Sqs => queues(&c).await,
            Service::DynamoDb => tables(&c).await,
            Service::SecretsManager => secrets(&c).await,
            Service::ParameterStore => parameters(&c).await,
            Service::Rds => databases(&c).await,
            Service::Efs => file_systems(&c).await,
            Service::Kinesis => streams(&c).await,
            Service::Sns => topics(&c).await,
        }
    }
}
