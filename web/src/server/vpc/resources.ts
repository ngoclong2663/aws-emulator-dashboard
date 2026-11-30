import "server-only";

import {
  AssociateRouteTableCommand,
  AuthorizeSecurityGroupEgressCommand,
  AuthorizeSecurityGroupIngressCommand,
  CreateRouteCommand,
  CreateSecurityGroupCommand,
  DeleteRouteCommand,
  DeleteRouteTableCommand,
  DeleteSecurityGroupCommand,
  DeleteSubnetCommand,
  DescribeRouteTablesCommand,
  DisassociateRouteTableCommand,
  ReplaceRouteTableAssociationCommand,
  RevokeSecurityGroupEgressCommand,
  RevokeSecurityGroupIngressCommand,
  type IpPermission,
} from "@aws-sdk/client-ec2";

import { formatCidr, parseCidr } from "@/features/vpc/cidr";
import type { TCreateGroupBody, TCreateRouteBody, TCreateRuleBody } from "@/features/vpc/schemas/vpc-schemas";
import type { TDirection } from "@/features/vpc/types";
import { getClients } from "@/server/emulator/clients";

import { assertGroupUnused, assertSubnetUnused } from "./network-users";

export async function deleteSubnet(id: string): Promise<void> {
  await assertSubnetUnused(id);
  const { ec2 } = await getClients();
  await ec2.send(new DeleteSubnetCommand({ SubnetId: id }));
}

/** Null goes back to the main route table. Re-associating fails in EC2, so an existing association is replaced. */
export async function setRouteTable(subnetId: string, routeTableId: string | null): Promise<void> {
  const { ec2 } = await getClients();
  const tables = await ec2.send(new DescribeRouteTablesCommand({ Filters: [{ Name: "association.subnet-id", Values: [subnetId] }] }));
  const current = tables.RouteTables?.flatMap((t) => t.Associations ?? []).find((a) => a.SubnetId === subnetId);
  const associationId = current?.RouteTableAssociationId;
  if (routeTableId === null) {
    if (associationId) await ec2.send(new DisassociateRouteTableCommand({ AssociationId: associationId }));
  } else if (!associationId) {
    await ec2.send(new AssociateRouteTableCommand({ RouteTableId: routeTableId, SubnetId: subnetId }));
  } else if (current?.RouteTableId !== routeTableId) {
    await ec2.send(new ReplaceRouteTableAssociationCommand({ AssociationId: associationId, RouteTableId: routeTableId }));
  }
}

export async function deleteRouteTable(id: string): Promise<void> {
  const { ec2 } = await getClients();
  await ec2.send(new DeleteRouteTableCommand({ RouteTableId: id }));
}

export async function createRoute(routeTableId: string, body: TCreateRouteBody): Promise<void> {
  const { ec2 } = await getClients();
  const target = body.target.startsWith("nat-") ? { NatGatewayId: body.target } : { GatewayId: body.target };
  await ec2.send(new CreateRouteCommand({ RouteTableId: routeTableId, DestinationCidrBlock: body.destination, ...target }));
}

export async function deleteRoute(routeTableId: string, destination: string): Promise<void> {
  const { ec2 } = await getClients();
  const key = destination.includes(":") ? { DestinationIpv6CidrBlock: destination } : { DestinationCidrBlock: destination };
  await ec2.send(new DeleteRouteCommand({ RouteTableId: routeTableId, ...key }));
}

export async function createGroup(vpcId: string, body: TCreateGroupBody): Promise<{ id: string }> {
  const { ec2 } = await getClients();
  const out = await ec2.send(new CreateSecurityGroupCommand({ VpcId: vpcId, GroupName: body.name, Description: body.description }));
  return { id: out.GroupId ?? "" };
}

export async function deleteGroup(id: string): Promise<void> {
  await assertGroupUnused(id);
  const { ec2 } = await getClients();
  await ec2.send(new DeleteSecurityGroupCommand({ GroupId: id }));
}

function toPermission(body: TCreateRuleBody): IpPermission {
  const description = body.description || undefined;
  const cidr = parseCidr(body.peer);
  const peer = cidr
    ? { IpRanges: [{ CidrIp: formatCidr(cidr), Description: description }] }
    : { UserIdGroupPairs: [{ GroupId: body.peer, Description: description }] };
  if (body.protocol === "all") return { IpProtocol: "-1", ...peer };
  if (body.protocol === "icmp") return { IpProtocol: "icmp", FromPort: -1, ToPort: -1, ...peer };
  return { IpProtocol: body.protocol, FromPort: body.fromPort, ToPort: body.toPort, ...peer };
}

export async function createRule(groupId: string, body: TCreateRuleBody): Promise<{ id: string }> {
  const { ec2 } = await getClients();
  const input = { GroupId: groupId, IpPermissions: [toPermission(body)] };
  const out =
    body.direction === "inbound"
      ? await ec2.send(new AuthorizeSecurityGroupIngressCommand(input))
      : await ec2.send(new AuthorizeSecurityGroupEgressCommand(input));
  return { id: out.SecurityGroupRules?.[0]?.SecurityGroupRuleId ?? "" };
}

export async function deleteRule(groupId: string, ruleId: string, direction: TDirection): Promise<void> {
  const { ec2 } = await getClients();
  const input = { GroupId: groupId, SecurityGroupRuleIds: [ruleId] };
  if (direction === "inbound") await ec2.send(new RevokeSecurityGroupIngressCommand(input));
  else await ec2.send(new RevokeSecurityGroupEgressCommand(input));
}
