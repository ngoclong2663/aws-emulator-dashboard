import "server-only";

import {
  CreateKeyPairCommand,
  DeleteKeyPairCommand,
  DescribeKeyPairsCommand,
  DescribeLaunchTemplatesCommand,
  paginateDescribeImages,
  paginateDescribeInstanceTypes,
  paginateDescribeLaunchTemplates,
  paginateDescribeLaunchTemplateVersions,
  type LaunchTemplate,
  type ResponseLaunchTemplateData,
} from "@aws-sdk/client-ec2";
import { GetParameterCommand } from "@aws-sdk/client-ssm";

import type { TCreateKeyPairBody } from "@/features/ec2/schemas/ec2-schemas";
import type { TImages, TInstanceType, TKeyPair, TLaunchTemplate, TLaunchTemplateData, TLaunchTemplateDetails, TNewKeyPair } from "@/features/ec2/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect } from "@/server/vpc/shared";

import { decode } from "./shared";

const LATEST_AMAZON_LINUX = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64";
/** Common families; the emulator knows more than 1,400 types. */
const FAMILIES = ["t3", "t3a", "t4g", "m6i", "m7g", "c6i", "c7g", "r6i", "r7g"];
const iso = (date: Date | undefined) => date?.toISOString() ?? null;

/** EBS-backed images, by name. `latest` is Amazon Linux 2023. */
export async function listImages(search: string): Promise<TImages> {
  const { ec2, ssm } = await getClients();
  const [images, latest] = await Promise.all([
    collect(paginateDescribeImages({ client: ec2 }, { Filters: [{ Name: "root-device-type", Values: ["ebs"] }] }), (p) => p.Images),
    ssm.send(new GetParameterCommand({ Name: LATEST_AMAZON_LINUX })).then(
      (out) => out.Parameter?.Value ?? null,
      () => null,
    ),
  ]);
  const needle = search.trim().toLowerCase();
  return {
    latest,
    images: images
      .map((i) => ({
        id: i.ImageId ?? "",
        name: i.Name ?? "",
        description: i.Description || null,
        architecture: i.Architecture ?? "",
        rootVolumeSize: i.BlockDeviceMappings?.find((m) => m.DeviceName === i.RootDeviceName)?.Ebs?.VolumeSize ?? 0,
      }))
      .filter((i) => !needle || `${i.id} ${i.name} ${i.description ?? ""}`.toLowerCase().includes(needle))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  };
}

export async function listInstanceTypes(): Promise<TInstanceType[]> {
  const { ec2 } = await getClients();
  const filters = [{ Name: "instance-type", Values: FAMILIES.map((f) => `${f}.*`) }];
  const types = await collect(paginateDescribeInstanceTypes({ client: ec2 }, { Filters: filters }), (p) => p.InstanceTypes);
  const family = (name: string) => FAMILIES.indexOf(name.split(".")[0]);
  return types
    .map((t) => ({
      name: t.InstanceType ?? "",
      vcpus: t.VCpuInfo?.DefaultVCpus ?? 0,
      memoryMib: t.MemoryInfo?.SizeInMiB ?? 0,
      architectures: [...((t.ProcessorInfo?.SupportedArchitectures as string[] | undefined) ?? [])].sort(),
    }))
    .sort((a, b) => family(a.name) - family(b.name) || a.vcpus - b.vcpus || a.memoryMib - b.memoryMib || (a.name < b.name ? -1 : 1));
}

export async function listKeyPairs(): Promise<TKeyPair[]> {
  const { ec2 } = await getClients();
  const out = await ec2.send(new DescribeKeyPairsCommand({}));
  return (out.KeyPairs ?? [])
    .map((k) => ({ name: k.KeyName ?? "", id: k.KeyPairId ?? "", type: k.KeyType ?? "", fingerprint: k.KeyFingerprint ?? "", createdAt: iso(k.CreateTime) }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The private key is in this answer and nowhere else. */
export async function createKeyPair(body: TCreateKeyPairBody): Promise<TNewKeyPair> {
  const { ec2 } = await getClients();
  const out = await ec2.send(new CreateKeyPairCommand({ KeyName: body.name, KeyType: body.type, KeyFormat: "pem" }));
  return { name: out.KeyName ?? body.name, fingerprint: out.KeyFingerprint ?? "", material: out.KeyMaterial ?? "" };
}

/** EC2 reports success for a missing key pair, so it is looked up first. */
export async function deleteKeyPair(name: string): Promise<void> {
  const { ec2 } = await getClients();
  if (!(await listKeyPairs()).some((k) => k.name === name)) throw new ApiError(404, "KEY_PAIR_NOT_FOUND", "The key pair does not exist");
  await ec2.send(new DeleteKeyPairCommand({ KeyName: name }));
}

const toTemplate = (t: LaunchTemplate): TLaunchTemplate => ({
  id: t.LaunchTemplateId ?? "",
  name: t.LaunchTemplateName ?? "",
  defaultVersion: t.DefaultVersionNumber ?? 0,
  latestVersion: t.LatestVersionNumber ?? 0,
  createdAt: iso(t.CreateTime),
});

export async function listLaunchTemplates(): Promise<TLaunchTemplate[]> {
  const { ec2 } = await getClients();
  const templates = await collect(paginateDescribeLaunchTemplates({ client: ec2 }, {}), (p) => p.LaunchTemplates);
  return templates.map(toTemplate).sort((a, b) => (a.name < b.name ? -1 : 1));
}

function toData(d: ResponseLaunchTemplateData | undefined): TLaunchTemplateData {
  const tags = d?.TagSpecifications?.find((t) => t.ResourceType === "instance")?.Tags ?? [];
  const nic = d?.NetworkInterfaces?.[0];
  return {
    imageId: d?.ImageId || null,
    instanceType: d?.InstanceType || null,
    keyName: d?.KeyName || null,
    subnetId: nic?.SubnetId || null,
    groupIds: d?.SecurityGroupIds?.length ? d.SecurityGroupIds : (nic?.Groups ?? []),
    userData: decode(d?.UserData),
    volumes: (d?.BlockDeviceMappings ?? []).map((m) => ({ device: m.DeviceName ?? "", size: m.Ebs?.VolumeSize ?? null, type: m.Ebs?.VolumeType ?? null })),
    tags: tags.map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
  };
}

export async function getLaunchTemplate(id: string): Promise<TLaunchTemplateDetails> {
  const { ec2 } = await getClients();
  const found = (await ec2.send(new DescribeLaunchTemplatesCommand({ LaunchTemplateIds: [id] }))).LaunchTemplates?.[0];
  if (!found) throw new ApiError(404, "LAUNCH_TEMPLATE_NOT_FOUND", "The launch template does not exist");
  const versions = await collect(paginateDescribeLaunchTemplateVersions({ client: ec2 }, { LaunchTemplateId: id }), (p) => p.LaunchTemplateVersions);
  return {
    ...toTemplate(found),
    versions: versions
      .map((v) => ({
        version: v.VersionNumber ?? 0,
        description: v.VersionDescription || null,
        isDefault: v.DefaultVersion ?? false,
        createdAt: iso(v.CreateTime),
        data: toData(v.LaunchTemplateData),
      }))
      .sort((a, b) => b.version - a.version),
  };
}
