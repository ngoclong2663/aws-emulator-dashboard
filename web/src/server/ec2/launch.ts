import "server-only";

import {
  DescribeImagesCommand,
  DescribeSubnetsCommand,
  RunInstancesCommand,
  type Image,
  type RunInstancesCommandOutput,
} from "@aws-sdk/client-ec2";

import type { TLaunchBody, TLaunchFromTemplateBody } from "@/features/ec2/schemas/ec2-schemas";
import { getClients } from "@/server/emulator/clients";
import { nameTag } from "@/server/vpc/shared";

import { architecturesOf, assertArchitecture, encode, fieldError, orField } from "./shared";

const launched = (out: RunInstancesCommandOutput) => ({ ids: (out.Instances ?? []).map((i) => i.InstanceId ?? "").sort() });

/**
 * The emulator launches what AWS refuses (measured): unknown images and subnets, root volumes
 * smaller than the image, and types of another architecture. So these are checked first.
 */
async function checkLaunch(body: TLaunchBody): Promise<Image> {
  const { ec2 } = await getClients();
  const images = await orField(ec2.send(new DescribeImagesCommand({ ImageIds: [body.imageId] })), "InvalidAMIID", "imageId", "The image does not exist");
  const image = images.Images?.[0];
  if (!image) throw fieldError("imageId", "The image does not exist");
  assertArchitecture(await architecturesOf(body.instanceType), image.Architecture, "the image");
  const subnets = await orField(ec2.send(new DescribeSubnetsCommand({ SubnetIds: [body.subnetId] })), "InvalidSubnetID", "subnetId", "The subnet does not exist");
  if (!subnets.Subnets?.length) throw fieldError("subnetId", "The subnet does not exist");
  const minimum = image.BlockDeviceMappings?.find((m) => m.DeviceName === image.RootDeviceName)?.Ebs?.VolumeSize ?? 0;
  if (body.volumeSize !== null && body.volumeSize < minimum) throw fieldError("volumeSize", `The image needs at least ${minimum} GiB`);
  return image;
}

export async function launch(body: TLaunchBody): Promise<{ ids: string[] }> {
  const { ec2 } = await getClients();
  const image = await checkLaunch(body);
  const groups = body.groupIds.length ? body.groupIds : undefined;
  // A public IP setting of its own needs an explicit network interface.
  const network =
    body.publicIp === "subnet"
      ? { SubnetId: body.subnetId, SecurityGroupIds: groups }
      : { NetworkInterfaces: [{ DeviceIndex: 0, SubnetId: body.subnetId, Groups: groups, AssociatePublicIpAddress: body.publicIp === "on" }] };
  const out = await ec2.send(
    new RunInstancesCommand({
      ImageId: body.imageId,
      InstanceType: body.instanceType as never,
      MinCount: body.count,
      MaxCount: body.count,
      KeyName: body.keyName || undefined,
      UserData: body.userData ? encode(body.userData) : undefined,
      BlockDeviceMappings: body.volumeSize === null ? undefined : [{ DeviceName: image.RootDeviceName, Ebs: { VolumeSize: body.volumeSize } }],
      TagSpecifications: nameTag("instance", body.name),
      ...network,
    }),
  );
  return launched(out);
}

export async function launchFromTemplate(id: string, body: TLaunchFromTemplateBody): Promise<{ ids: string[] }> {
  const { ec2 } = await getClients();
  if (body.subnetId) {
    await orField(ec2.send(new DescribeSubnetsCommand({ SubnetIds: [body.subnetId] })), "InvalidSubnetID", "subnetId", "The subnet does not exist");
  }
  const out = await ec2.send(
    new RunInstancesCommand({
      LaunchTemplate: { LaunchTemplateId: id, Version: String(body.version) },
      MinCount: body.count,
      MaxCount: body.count,
      SubnetId: body.subnetId || undefined,
    }),
  );
  return launched(out);
}
