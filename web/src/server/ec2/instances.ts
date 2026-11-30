import "server-only";

import {
  DescribeInstanceAttributeCommand,
  DescribeInstancesCommand,
  DescribeInstanceStatusCommand,
  GetConsoleOutputCommand,
  ModifyInstanceAttributeCommand,
  paginateDescribeInstances,
  paginateDescribeVolumes,
  RebootInstancesCommand,
  StartInstancesCommand,
  StopInstancesCommand,
  TerminateInstancesCommand,
  type Instance,
  type InstanceStateChange,
} from "@aws-sdk/client-ec2";

import type { TInstance, TInstanceAction, TInstanceDetails, TStateChange } from "@/features/ec2/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect, nameOf } from "@/server/vpc/shared";

import { architecturesOf, assertArchitecture, decode } from "./shared";

function toInstance(i: Instance): TInstance {
  return {
    id: i.InstanceId ?? "",
    name: nameOf(i.Tags),
    state: i.State?.Name ?? "",
    type: i.InstanceType ?? "",
    imageId: i.ImageId ?? "",
    architecture: i.Architecture ?? "",
    privateIp: i.PrivateIpAddress || null,
    publicIp: i.PublicIpAddress || null,
    availabilityZone: i.Placement?.AvailabilityZone ?? "",
    subnetId: i.SubnetId || null,
    vpcId: i.VpcId || null,
    keyName: i.KeyName || null,
    launchedAt: i.LaunchTime?.toISOString() ?? null,
    groups: (i.SecurityGroups ?? []).map((g) => ({ id: g.GroupId ?? "", name: g.GroupName ?? "" })),
    tags: (i.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
  };
}

/** Newest first. Terminated instances stay listed for a while, as on AWS. */
export async function listInstances(): Promise<TInstance[]> {
  const { ec2 } = await getClients();
  const reservations = await collect(paginateDescribeInstances({ client: ec2 }, {}), (p) => p.Reservations);
  return reservations
    .flatMap((r) => r.Instances ?? [])
    .map(toInstance)
    .sort((a, b) => ((b.launchedAt ?? "") === (a.launchedAt ?? "") ? (a.id < b.id ? -1 : 1) : (b.launchedAt ?? "") < (a.launchedAt ?? "") ? -1 : 1));
}

async function describe(id: string): Promise<Instance> {
  const { ec2 } = await getClients();
  const out = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [id] }));
  const found = out.Reservations?.[0]?.Instances?.[0];
  if (!found) throw new ApiError(404, "INSTANCE_NOT_FOUND", "The instance does not exist");
  return found;
}

export async function getInstance(id: string): Promise<TInstanceDetails> {
  const { ec2 } = await getClients();
  const instance = toInstance(await describe(id));
  // Attributes can't be read once an instance is terminated.
  const gone = instance.state === "terminated";
  const attribute = (Attribute: "userData" | "disableApiTermination") => ec2.send(new DescribeInstanceAttributeCommand({ InstanceId: id, Attribute }));
  const [status, volumes, userData, protection] = await Promise.all([
    ec2.send(new DescribeInstanceStatusCommand({ InstanceIds: [id] })),
    collect(paginateDescribeVolumes({ client: ec2 }, { Filters: [{ Name: "attachment.instance-id", Values: [id] }] }), (p) => p.Volumes),
    gone ? null : attribute("userData"),
    gone ? null : attribute("disableApiTermination"),
  ]);
  const checks = status.InstanceStatuses?.[0];
  return {
    ...instance,
    systemStatus: checks?.SystemStatus?.Status ?? null,
    instanceStatus: checks?.InstanceStatus?.Status ?? null,
    terminationProtection: protection?.DisableApiTermination?.Value ?? false,
    userData: decode(userData?.UserData?.Value),
    volumes: volumes
      .map((v) => {
        const attachment = v.Attachments?.find((a) => a.InstanceId === id);
        return {
          id: v.VolumeId ?? "",
          device: attachment?.Device ?? "",
          size: v.Size ?? 0,
          type: v.VolumeType ?? "",
          state: v.State ?? "",
          deleteOnTermination: attachment?.DeleteOnTermination ?? false,
        };
      })
      .sort((a, b) => (a.device < b.device ? -1 : 1)),
  };
}

const changes = (list: InstanceStateChange[] | undefined): TStateChange[] =>
  (list ?? []).map((c) => ({ id: c.InstanceId ?? "", state: c.CurrentState?.Name ?? "" })).sort((a, b) => (a.id < b.id ? -1 : 1));

/** EC2 applies an action to every instance or to none. */
export async function runAction(action: TInstanceAction, ids: string[]): Promise<TStateChange[]> {
  const { ec2 } = await getClients();
  const input = { InstanceIds: ids };
  switch (action) {
    case "start":
      return changes((await ec2.send(new StartInstancesCommand(input))).StartingInstances);
    case "stop":
      return changes((await ec2.send(new StopInstancesCommand(input))).StoppingInstances);
    case "terminate":
      return changes((await ec2.send(new TerminateInstancesCommand(input))).TerminatingInstances);
    case "reboot":
      // Rebooting reports no state: the instances stay running.
      await ec2.send(new RebootInstancesCommand(input));
      return [...ids].sort().map((id) => ({ id, state: "running" }));
  }
}

/** The emulator also accepts a type of another architecture (measured), which AWS refuses. */
export async function changeType(id: string, instanceType: string): Promise<void> {
  const { ec2 } = await getClients();
  const instance = await describe(id);
  assertArchitecture(await architecturesOf(instanceType), instance.Architecture, "the instance");
  await ec2.send(new ModifyInstanceAttributeCommand({ InstanceId: id, InstanceType: { Value: instanceType } }));
}

/** The emulator writes this log itself: nothing boots. */
export async function getConsole(id: string): Promise<{ output: string }> {
  const { ec2 } = await getClients();
  return { output: decode((await ec2.send(new GetConsoleOutputCommand({ InstanceId: id }))).Output) ?? "" };
}
