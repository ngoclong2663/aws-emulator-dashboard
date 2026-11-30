import "server-only";

import { DescribeVpcsCommand, paginateDescribeInstances } from "@aws-sdk/client-ec2";
import {
  CreateTargetGroupCommand,
  DeleteTargetGroupCommand,
  DeregisterTargetsCommand,
  DescribeTargetGroupsCommand,
  ModifyTargetGroupCommand,
  RegisterTargetsCommand,
  type TargetGroup,
} from "@aws-sdk/client-elastic-load-balancing-v2";

import type { TCreateTargetGroupBody, THealthCheckBody, TTargetsBody } from "@/features/elb/schemas/elb-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect } from "@/server/vpc/shared";

import { conflict, explained, fieldError } from "./errors";
import { listTargetGroups } from "./target-groups";

/** A TCP check has no path and no codes. */
const toHealthCheck = (h: THealthCheckBody) => ({
  HealthCheckProtocol: h.checkProtocol,
  HealthCheckIntervalSeconds: h.interval,
  HealthCheckTimeoutSeconds: h.timeout,
  HealthyThresholdCount: h.healthyThreshold,
  UnhealthyThresholdCount: h.unhealthyThreshold,
  ...(h.checkProtocol === "TCP" ? {} : { HealthCheckPath: h.path, Matcher: { HttpCode: h.matcher } }),
});

async function requireVpc(id: string): Promise<void> {
  const { ec2 } = await getClients();
  const missing = () => fieldError("vpcId", "The VPC does not exist");
  try {
    const out = await ec2.send(new DescribeVpcsCommand({ VpcIds: [id] }));
    if (!out.Vpcs?.length) throw missing();
  } catch (err) {
    throw (err as { name?: string }).name?.startsWith("InvalidVpcID") ? missing() : err;
  }
}

/** The emulator takes any VPC ID and returns an identical group as if it were new, so both are checked first. */
export async function createTargetGroup(body: TCreateTargetGroupBody): Promise<{ arn: string }> {
  const { elb } = await getClients();
  await requireVpc(body.vpcId);
  if ((await listTargetGroups({})).some((g) => g.name === body.name)) throw conflict("TARGET_GROUP_ALREADY_EXISTS", "A target group with this name already exists");
  const out = await explained(
    elb.send(
      new CreateTargetGroupCommand({ Name: body.name, TargetType: body.targetType, Protocol: body.protocol, Port: body.port, VpcId: body.vpcId, ...toHealthCheck(body) }),
    ),
  );
  return { arn: out.TargetGroups?.[0]?.TargetGroupArn ?? "" };
}

async function findTargetGroup(arn: string): Promise<TargetGroup> {
  const { elb } = await getClients();
  const found = (await elb.send(new DescribeTargetGroupsCommand({ TargetGroupArns: [arn] }))).TargetGroups?.[0];
  if (!found) throw new ApiError(404, "TARGET_GROUP_NOT_FOUND", "The target group does not exist");
  return found;
}

export async function updateHealthCheck(arn: string, body: THealthCheckBody): Promise<void> {
  const { elb } = await getClients();
  const group = await findTargetGroup(arn);
  if ((group.Protocol === "HTTP" || group.Protocol === "HTTPS") && body.checkProtocol === "TCP") {
    throw fieldError("checkProtocol", "HTTP and HTTPS groups are checked over HTTP or HTTPS");
  }
  await explained(elb.send(new ModifyTargetGroupCommand({ TargetGroupArn: arn, ...toHealthCheck(body) })));
}

/** Deleting a missing group succeeds, so it is looked up first. */
export async function deleteTargetGroup(arn: string): Promise<void> {
  const { elb } = await getClients();
  await findTargetGroup(arn);
  await explained(elb.send(new DeleteTargetGroupCommand({ TargetGroupArn: arn })));
}

/** AWS only takes running instances; the emulator takes any (measured). */
async function checkInstances(ids: string[]): Promise<void> {
  const { ec2 } = await getClients();
  // A filter, so that a missing ID is simply not found.
  const pages = paginateDescribeInstances({ client: ec2 }, { Filters: [{ Name: "instance-id", Values: ids }] });
  const found = (await collect(pages, (p) => p.Reservations)).flatMap((r) => r.Instances ?? []);
  for (const id of ids) {
    const state = found.find((i) => i.InstanceId === id)?.State?.Name;
    if (!state) throw fieldError("targets", `Instance ${id} does not exist`);
    if (state !== "running") throw fieldError("targets", `Instance ${id} is ${state}: only running instances can be registered`);
  }
}

const toTargets = ({ targets }: TTargetsBody) => targets.map((t) => ({ Id: t.id, ...(t.port === null ? {} : { Port: t.port }) }));

/** All or nothing: one wrong target fails the whole call. */
export async function registerTargets(arn: string, body: TTargetsBody): Promise<void> {
  const { elb } = await getClients();
  const group = await findTargetGroup(arn);
  if (group.TargetType === "instance") await checkInstances([...new Set(body.targets.map((t) => t.id))]);
  else if (group.TargetType !== "ip") throw fieldError("targets", "Only instances and IP addresses can be registered here");
  try {
    await elb.send(new RegisterTargetsCommand({ TargetGroupArn: arn, Targets: toTargets(body) }));
  } catch (err) {
    const { name = "", message = "" } = err as { name?: string; message?: string };
    throw name === "ValidationError" || name.startsWith("InvalidTarget") ? fieldError("targets", message) : err;
  }
}

/** As on AWS, deregistering a target that isn't there succeeds. */
export async function deregisterTargets(arn: string, body: TTargetsBody): Promise<void> {
  const { elb } = await getClients();
  await findTargetGroup(arn);
  await elb.send(new DeregisterTargetsCommand({ TargetGroupArn: arn, Targets: toTargets(body) }));
}
