use async_trait::async_trait;
use aws_sdk_ec2::{
    Client,
    primitives::DateTime,
    types::{
        AttributeValue, BlockDeviceMapping, EbsBlockDevice, Filter, InstanceAttributeName,
        InstanceNetworkInterfaceSpecification, InstanceStateChange,
        InstanceType as AwsInstanceType, KeyFormat, KeyType, LaunchTemplateSpecification,
        ResourceType, ResponseLaunchTemplateData, Tag as AwsTag, TagSpecification,
    },
};
use aws_smithy_types::base64;
use shared::aws::{AwsClients, aws_failure, iso_from_millis};

use crate::{
    domain::{
        Action, GroupRef, Image, Instance, InstanceType, KeyPair, Launch, LaunchTemplate,
        NewKeyPair, PublicIp, StateChange, StatusChecks, Tag, TemplateData, TemplateLaunch,
        TemplateVersion, TemplateVolume, Volume,
    },
    error::Ec2Error,
    ports::out::ComputeStore,
};

type R<T> = Result<T, Ec2Error>;

const LATEST_AMAZON_LINUX: &str =
    "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64";

/// [`ComputeStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsComputeStore {
    aws: AwsClients,
}

impl AwsComputeStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn ec2(&self) -> R<Client> {
        Ok(self.aws.get().await?.ec2)
    }
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn text(value: Option<&str>) -> Option<String> {
    value.filter(|v| !v.is_empty()).map(str::to_owned)
}

fn iso(date: Option<&DateTime>) -> Option<String> {
    date.and_then(|d| d.to_millis().ok()).map(iso_from_millis)
}

/// User data and console output travel as Base64.
fn decode(value: Option<&str>) -> Option<String> {
    let bytes = base64::decode(value.filter(|v| !v.is_empty())?).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn tags(tags: &[AwsTag]) -> Vec<Tag> {
    tags.iter()
        .map(|t| Tag {
            key: owned(t.key()),
            value: owned(t.value()),
        })
        .collect()
}

fn instance(i: &aws_sdk_ec2::types::Instance) -> Instance {
    Instance {
        id: owned(i.instance_id()),
        name: text(
            i.tags()
                .iter()
                .find(|t| t.key() == Some("Name"))
                .and_then(|t| t.value()),
        ),
        state: owned(i.state().and_then(|s| s.name()).map(|n| n.as_str())),
        kind: owned(i.instance_type().map(|t| t.as_str())),
        image_id: owned(i.image_id()),
        architecture: owned(i.architecture().map(|a| a.as_str())),
        private_ip: text(i.private_ip_address()),
        public_ip: text(i.public_ip_address()),
        availability_zone: owned(i.placement().and_then(|p| p.availability_zone())),
        subnet_id: text(i.subnet_id()),
        vpc_id: text(i.vpc_id()),
        key_name: text(i.key_name()),
        launched_at: iso(i.launch_time()),
        groups: i
            .security_groups()
            .iter()
            .map(|g| GroupRef {
                id: owned(g.group_id()),
                name: owned(g.group_name()),
            })
            .collect(),
        tags: tags(i.tags()),
    }
}

fn image(i: &aws_sdk_ec2::types::Image) -> Image {
    Image {
        id: owned(i.image_id()),
        name: owned(i.name()),
        description: text(i.description()),
        architecture: owned(i.architecture().map(|a| a.as_str())),
        root_volume_size: i
            .block_device_mappings()
            .iter()
            .find(|m| m.device_name() == i.root_device_name())
            .and_then(|m| m.ebs())
            .and_then(|e| e.volume_size())
            .unwrap_or(0),
        root_device: owned(i.root_device_name()),
    }
}

fn architectures(t: &aws_sdk_ec2::types::InstanceTypeInfo) -> Vec<String> {
    t.processor_info()
        .map(|p| {
            p.supported_architectures()
                .iter()
                .map(|a| a.as_str().to_owned())
                .collect()
        })
        .unwrap_or_default()
}

fn changes(list: &[InstanceStateChange]) -> Vec<StateChange> {
    list.iter()
        .map(|c| StateChange {
            id: owned(c.instance_id()),
            state: owned(c.current_state().and_then(|s| s.name()).map(|n| n.as_str())),
        })
        .collect()
}

fn template(t: &aws_sdk_ec2::types::LaunchTemplate) -> LaunchTemplate {
    LaunchTemplate {
        id: owned(t.launch_template_id()),
        name: owned(t.launch_template_name()),
        default_version: t.default_version_number().unwrap_or(0),
        latest_version: t.latest_version_number().unwrap_or(0),
        created_at: iso(t.create_time()),
    }
}

fn template_data(d: &ResponseLaunchTemplateData) -> TemplateData {
    let nic = d.network_interfaces().first();
    let groups = if d.security_group_ids().is_empty() {
        nic.map(|n| n.groups().to_vec()).unwrap_or_default()
    } else {
        d.security_group_ids().to_vec()
    };
    TemplateData {
        image_id: text(d.image_id()),
        instance_type: text(d.instance_type().map(|t| t.as_str())),
        key_name: text(d.key_name()),
        subnet_id: text(nic.and_then(|n| n.subnet_id())),
        group_ids: groups,
        user_data: decode(d.user_data()),
        volumes: d
            .block_device_mappings()
            .iter()
            .map(|m| TemplateVolume {
                device: owned(m.device_name()),
                size: m.ebs().and_then(|e| e.volume_size()),
                kind: text(m.ebs().and_then(|e| e.volume_type()).map(|t| t.as_str())),
            })
            .collect(),
        tags: d
            .tag_specifications()
            .iter()
            .find(|s| s.resource_type() == Some(&ResourceType::Instance))
            .map(|s| tags(s.tags()))
            .unwrap_or_default(),
    }
}

/// Every item of a paginated call.
macro_rules! all {
    ($request:expr) => {
        $request
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

/// Sends a request and maps its error.
macro_rules! send {
    ($request:expr) => {
        $request.send().await.map_err(aws_failure)?
    };
}

#[async_trait]
impl ComputeStore for AwsComputeStore {
    async fn instances(&self) -> R<Vec<Instance>> {
        let reservations = all!(self.ec2().await?.describe_instances());
        Ok(reservations
            .iter()
            .flat_map(|r| r.instances())
            .map(instance)
            .collect())
    }

    async fn instance(&self, id: &str) -> R<Instance> {
        let out = send!(self.ec2().await?.describe_instances().instance_ids(id));
        out.reservations()
            .iter()
            .flat_map(|r| r.instances())
            .next()
            .map(instance)
            .ok_or(Ec2Error::InstanceNotFound)
    }

    async fn status(&self, id: &str) -> R<StatusChecks> {
        let out = send!(
            self.ec2()
                .await?
                .describe_instance_status()
                .instance_ids(id)
        );
        let summary = |s: Option<&aws_sdk_ec2::types::InstanceStatusSummary>| {
            text(s.and_then(|s| s.status()).map(|s| s.as_str()))
        };
        Ok(out
            .instance_statuses()
            .first()
            .map(|s| StatusChecks {
                system: summary(s.system_status()),
                instance: summary(s.instance_status()),
            })
            .unwrap_or_default())
    }

    async fn volumes(&self, id: &str) -> R<Vec<Volume>> {
        let attached = Filter::builder()
            .name("attachment.instance-id")
            .values(id)
            .build();
        let volumes = all!(self.ec2().await?.describe_volumes().filters(attached));
        Ok(volumes
            .iter()
            .map(|v| {
                let attachment = v.attachments().iter().find(|a| a.instance_id() == Some(id));
                Volume {
                    id: owned(v.volume_id()),
                    device: owned(attachment.and_then(|a| a.device())),
                    size: v.size().unwrap_or(0),
                    kind: owned(v.volume_type().map(|t| t.as_str())),
                    state: owned(v.state().map(|s| s.as_str())),
                    delete_on_termination: attachment
                        .and_then(|a| a.delete_on_termination())
                        .unwrap_or(false),
                }
            })
            .collect())
    }

    async fn user_data(&self, id: &str) -> R<Option<String>> {
        let out = send!(
            self.ec2()
                .await?
                .describe_instance_attribute()
                .instance_id(id)
                .attribute(InstanceAttributeName::UserData)
        );
        Ok(decode(out.user_data().and_then(|a| a.value())))
    }

    async fn termination_protection(&self, id: &str) -> R<bool> {
        let out = send!(
            self.ec2()
                .await?
                .describe_instance_attribute()
                .instance_id(id)
                .attribute(InstanceAttributeName::DisableApiTermination)
        );
        Ok(out
            .disable_api_termination()
            .and_then(|a| a.value())
            .unwrap_or(false))
    }

    async fn console(&self, id: &str) -> R<String> {
        let out = send!(self.ec2().await?.get_console_output().instance_id(id));
        Ok(decode(out.output()).unwrap_or_default())
    }

    async fn act(&self, action: Action, ids: &[String]) -> R<Vec<StateChange>> {
        let ec2 = self.ec2().await?;
        let list = Some(ids.to_vec());
        Ok(match action {
            Action::Start => {
                changes(send!(ec2.start_instances().set_instance_ids(list)).starting_instances())
            }
            Action::Stop => {
                changes(send!(ec2.stop_instances().set_instance_ids(list)).stopping_instances())
            }
            Action::Terminate => changes(
                send!(ec2.terminate_instances().set_instance_ids(list)).terminating_instances(),
            ),
            Action::Reboot => {
                // Rebooting reports no state: the instances stay running.
                send!(ec2.reboot_instances().set_instance_ids(list));
                ids.iter()
                    .map(|id| StateChange {
                        id: id.clone(),
                        state: "running".into(),
                    })
                    .collect()
            }
        })
    }

    async fn set_type(&self, id: &str, instance_type: &str) -> R<()> {
        send!(
            self.ec2()
                .await?
                .modify_instance_attribute()
                .instance_id(id)
                .instance_type(AttributeValue::builder().value(instance_type).build())
        );
        Ok(())
    }

    async fn images(&self) -> R<Vec<Image>> {
        let ebs = Filter::builder()
            .name("root-device-type")
            .values("ebs")
            .build();
        let images = all!(self.ec2().await?.describe_images().filters(ebs));
        Ok(images.iter().map(image).collect())
    }

    async fn image(&self, id: &str) -> R<Option<Image>> {
        let out = send!(self.ec2().await?.describe_images().image_ids(id));
        Ok(out.images().first().map(image))
    }

    async fn latest_image(&self) -> Option<String> {
        let ssm = self.aws.get().await.ok()?.ssm;
        let out = ssm
            .get_parameter()
            .name(LATEST_AMAZON_LINUX)
            .send()
            .await
            .ok()?;
        out.parameter()?.value().map(str::to_owned)
    }

    async fn types(&self, families: &[&str]) -> R<Vec<InstanceType>> {
        let names = families.iter().map(|f| format!("{f}.*")).collect();
        let of_families = Filter::builder()
            .name("instance-type")
            .set_values(Some(names))
            .build();
        let types = all!(
            self.ec2()
                .await?
                .describe_instance_types()
                .filters(of_families)
        );
        Ok(types
            .iter()
            .map(|t| {
                let mut architectures = architectures(t);
                architectures.sort();
                InstanceType {
                    name: owned(t.instance_type().map(|n| n.as_str())),
                    vcpus: t.v_cpu_info().and_then(|c| c.default_v_cpus()).unwrap_or(0),
                    memory_mib: t.memory_info().and_then(|m| m.size_in_mib()).unwrap_or(0),
                    architectures,
                }
            })
            .collect())
    }

    async fn architectures(&self, instance_type: &str) -> R<Vec<String>> {
        let out = send!(
            self.ec2()
                .await?
                .describe_instance_types()
                .instance_types(AwsInstanceType::from(instance_type))
        );
        Ok(out
            .instance_types()
            .first()
            .map(architectures)
            .unwrap_or_default())
    }

    async fn subnet_exists(&self, id: &str) -> R<bool> {
        let out = send!(self.ec2().await?.describe_subnets().subnet_ids(id));
        Ok(!out.subnets().is_empty())
    }

    async fn run(&self, launch: &Launch, root_device: &str) -> R<Vec<String>> {
        let mut request = self
            .ec2()
            .await?
            .run_instances()
            .image_id(&launch.image_id)
            .instance_type(AwsInstanceType::from(launch.instance_type.as_str()))
            .min_count(launch.count)
            .max_count(launch.count)
            .set_key_name(text(Some(&launch.key_name)))
            .set_user_data(
                text(Some(&launch.user_data)).map(|data| base64::encode(data.as_bytes())),
            );
        if let Some(size) = launch.volume_size {
            request = request.block_device_mappings(
                BlockDeviceMapping::builder()
                    .device_name(root_device)
                    .ebs(EbsBlockDevice::builder().volume_size(size).build())
                    .build(),
            );
        }
        if !launch.name.is_empty() {
            request = request.tag_specifications(
                TagSpecification::builder()
                    .resource_type(ResourceType::Instance)
                    .tags(AwsTag::builder().key("Name").value(&launch.name).build())
                    .build(),
            );
        }
        let groups = Some(launch.group_ids.clone()).filter(|g| !g.is_empty());
        // A public IP setting of its own needs an explicit network interface.
        request = match launch.public_ip {
            PublicIp::Subnet => request
                .subnet_id(&launch.subnet_id)
                .set_security_group_ids(groups),
            PublicIp::On | PublicIp::Off => request.network_interfaces(
                InstanceNetworkInterfaceSpecification::builder()
                    .device_index(0)
                    .subnet_id(&launch.subnet_id)
                    .set_groups(groups)
                    .associate_public_ip_address(launch.public_ip == PublicIp::On)
                    .build(),
            ),
        };
        let out = send!(request);
        Ok(out
            .instances()
            .iter()
            .map(|i| owned(i.instance_id()))
            .collect())
    }

    async fn run_template(&self, launch: &TemplateLaunch) -> R<Vec<String>> {
        let template = LaunchTemplateSpecification::builder()
            .launch_template_id(&launch.template_id)
            .version(launch.version.to_string())
            .build();
        let out = send!(
            self.ec2()
                .await?
                .run_instances()
                .launch_template(template)
                .min_count(launch.count)
                .max_count(launch.count)
                .set_subnet_id(text(Some(&launch.subnet_id)))
        );
        Ok(out
            .instances()
            .iter()
            .map(|i| owned(i.instance_id()))
            .collect())
    }

    async fn key_pairs(&self) -> R<Vec<KeyPair>> {
        let out = send!(self.ec2().await?.describe_key_pairs());
        Ok(out
            .key_pairs()
            .iter()
            .map(|k| KeyPair {
                name: owned(k.key_name()),
                id: owned(k.key_pair_id()),
                kind: owned(k.key_type().map(|t| t.as_str())),
                fingerprint: owned(k.key_fingerprint()),
                created_at: iso(k.create_time()),
            })
            .collect())
    }

    async fn create_key_pair(&self, name: &str, ed25519: bool) -> R<NewKeyPair> {
        let kind = if ed25519 {
            KeyType::Ed25519
        } else {
            KeyType::Rsa
        };
        let out = send!(
            self.ec2()
                .await?
                .create_key_pair()
                .key_name(name)
                .key_type(kind)
                .key_format(KeyFormat::Pem)
        );
        Ok(NewKeyPair {
            name: out.key_name().unwrap_or(name).to_owned(),
            fingerprint: owned(out.key_fingerprint()),
            material: owned(out.key_material()),
        })
    }

    async fn delete_key_pair(&self, name: &str) -> R<()> {
        send!(self.ec2().await?.delete_key_pair().key_name(name));
        Ok(())
    }

    async fn templates(&self) -> R<Vec<LaunchTemplate>> {
        let templates = all!(self.ec2().await?.describe_launch_templates());
        Ok(templates.iter().map(template).collect())
    }

    async fn template(&self, id: &str) -> R<LaunchTemplate> {
        let out = send!(
            self.ec2()
                .await?
                .describe_launch_templates()
                .launch_template_ids(id)
        );
        out.launch_templates()
            .first()
            .map(template)
            .ok_or(Ec2Error::TemplateNotFound)
    }

    async fn template_versions(&self, id: &str) -> R<Vec<TemplateVersion>> {
        let versions = all!(
            self.ec2()
                .await?
                .describe_launch_template_versions()
                .launch_template_id(id)
        );
        Ok(versions
            .iter()
            .map(|v| TemplateVersion {
                version: v.version_number().unwrap_or(0),
                description: text(v.version_description()),
                is_default: v.default_version().unwrap_or(false),
                created_at: iso(v.create_time()),
                data: v
                    .launch_template_data()
                    .map(template_data)
                    .unwrap_or_default(),
            })
            .collect())
    }
}
