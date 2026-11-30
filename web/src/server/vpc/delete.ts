import "server-only";

import {
  DeleteInternetGatewayCommand,
  DeleteNatGatewayCommand,
  DeleteNetworkAclCommand,
  DeleteRouteTableCommand,
  DeleteSecurityGroupCommand,
  DeleteSubnetCommand,
  DeleteVpcCommand,
  DeleteVpcEndpointsCommand,
  DescribeNatGatewaysCommand,
  DetachInternetGatewayCommand,
  ReleaseAddressCommand,
  RevokeSecurityGroupEgressCommand,
  RevokeSecurityGroupIngressCommand,
} from "@aws-sdk/client-ec2";

import type { TDeleted, TDeleteStep, TTopology } from "@/features/vpc/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { setRouteTable } from "./resources";
import { waitFor } from "./shared";
import { getTopology } from "./topology";

/** Deletes a NAT gateway, waits until it's gone, then releases the Elastic IPs it used. */
async function deleteNat(id: string): Promise<TDeleted[]> {
  const { ec2 } = await getClients();
  const describe = async () => (await ec2.send(new DescribeNatGatewaysCommand({ NatGatewayIds: [id] }))).NatGateways?.[0];
  const addresses = ((await describe())?.NatGatewayAddresses ?? []).flatMap((a) => (a.AllocationId ? [a.AllocationId] : []));
  await ec2.send(new DeleteNatGatewayCommand({ NatGatewayId: id }));
  if (!(await waitFor(async () => (await describe())?.State === "deleted"))) {
    throw new ApiError(409, "DEPENDENCY_VIOLATION", `NAT gateway ${id} is still being deleted. Try again.`);
  }
  for (const address of addresses) await ec2.send(new ReleaseAddressCommand({ AllocationId: address }));
  return [{ kind: "NAT gateway", id }, ...addresses.map((a) => ({ kind: "Elastic IP", id: a }))];
}

/** Groups that reference each other can't be deleted, so every reference goes first. */
async function deleteGroups(topology: TTopology): Promise<TDeleted[]> {
  const { ec2 } = await getClients();
  const custom = topology.securityGroups.filter((g) => !g.isDefault);
  for (const group of topology.securityGroups) {
    for (const rule of group.rules.filter((r) => custom.some((c) => c.id === r.peer))) {
      const input = { GroupId: group.id, SecurityGroupRuleIds: [rule.id] };
      if (rule.direction === "inbound") await ec2.send(new RevokeSecurityGroupIngressCommand(input));
      else await ec2.send(new RevokeSecurityGroupEgressCommand(input));
    }
  }
  for (const group of custom) await ec2.send(new DeleteSecurityGroupCommand({ GroupId: group.id }));
  return custom.map((g) => ({ kind: "Security group", id: g.id }));
}

/**
 * Deletes the next layer of a VPC, so the console can show progress and a stopped delete can resume.
 * Order: endpoints, NAT gateways (and their Elastic IPs), route tables, security groups, internet
 * gateways, subnets, network ACLs, the VPC. The default VPC, and a VPC with
 * instances or other attached resources, are refused before anything is touched.
 */
export async function deleteNext(id: string): Promise<TDeleteStep> {
  const { ec2 } = await getClients();
  const t = await getTopology(id);
  if (t.vpc.isDefault) throw new ApiError(409, "DEFAULT_VPC", "The default VPC can't be deleted here");
  if (t.instances.length) {
    throw new ApiError(409, "DEPENDENCY_VIOLATION", `Terminate the instances in this VPC first: ${t.instances.map((i) => i.id).join(", ")}`, {
      instances: t.instances.map((i) => i.id),
    });
  }
  if (t.blockers.length) {
    const users = t.blockers.map((b) => b.description || b.id);
    throw new ApiError(409, "DEPENDENCY_VIOLATION", `Delete what still uses this VPC first: ${[...new Set(users)].join(", ")}`, {
      blockers: t.blockers.map(({ id, kind }) => ({ id, kind })),
    });
  }
  const step = (deleted: TDeleted[]): TDeleteStep => ({ deleted, done: false });

  if (t.endpoints.length) {
    const ids = t.endpoints.map((e) => e.id);
    const out = await ec2.send(new DeleteVpcEndpointsCommand({ VpcEndpointIds: ids }));
    if (out.Unsuccessful?.length) {
      throw new ApiError(409, "DEPENDENCY_VIOLATION", out.Unsuccessful[0].Error?.Message ?? "An endpoint could not be deleted");
    }
    return step(ids.map((e) => ({ kind: "Endpoint", id: e })));
  }
  if (t.natGateways.length) return step(await deleteNat(t.natGateways[0].id));

  const tables = t.routeTables.filter((r) => !r.main);
  if (tables.length) {
    for (const table of tables) {
      for (const subnetId of table.subnetIds) await setRouteTable(subnetId, null);
      await ec2.send(new DeleteRouteTableCommand({ RouteTableId: table.id }));
    }
    return step(tables.map((r) => ({ kind: "Route table", id: r.id })));
  }
  if (t.securityGroups.some((g) => !g.isDefault)) return step(await deleteGroups(t));
  if (t.internetGateways.length) {
    for (const gateway of t.internetGateways) {
      await ec2.send(new DetachInternetGatewayCommand({ VpcId: id, InternetGatewayId: gateway.id }));
      await ec2.send(new DeleteInternetGatewayCommand({ InternetGatewayId: gateway.id }));
    }
    return step(t.internetGateways.map((g) => ({ kind: "Internet gateway", id: g.id })));
  }
  if (t.subnets.length) {
    for (const subnet of t.subnets) await ec2.send(new DeleteSubnetCommand({ SubnetId: subnet.id }));
    return step(t.subnets.map((s) => ({ kind: "Subnet", id: s.id })));
  }
  const acls = t.networkAcls.filter((a) => !a.isDefault);
  if (acls.length) {
    for (const acl of acls) await ec2.send(new DeleteNetworkAclCommand({ NetworkAclId: acl.id }));
    return step(acls.map((a) => ({ kind: "Network ACL", id: a.id })));
  }
  await ec2.send(new DeleteVpcCommand({ VpcId: id }));
  return { deleted: [{ kind: "VPC", id }], done: true };
}
