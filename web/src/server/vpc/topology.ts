import "server-only";

import {
  DescribeAvailabilityZonesCommand,
  DescribeVpcAttributeCommand,
  DescribeVpcsCommand,
  paginateDescribeInstances,
  paginateDescribeInternetGateways,
  paginateDescribeNatGateways,
  paginateDescribeNetworkAcls,
  paginateDescribeNetworkInterfaces,
  paginateDescribeRouteTables,
  paginateDescribeSecurityGroupRules,
  paginateDescribeSecurityGroups,
  paginateDescribeSubnets,
  paginateDescribeVpcEndpoints,
  paginateDescribeVpcs,
  type NetworkAclEntry,
  type NetworkInterface,
  type Route,
  type SecurityGroupRule,
  type Vpc,
} from "@aws-sdk/client-ec2";

import type { TBlocker, TNaclEntry, TRoute, TRouteTable, TSecurityRule, TSubnetKind, TTargetType, TTopology, TVpcSummary, TZone } from "@/features/vpc/types";
import { listLoadBalancers } from "@/server/elb/load-balancers";
import { placedCaches, type TPlacedCache } from "@/server/elasticache/caches";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { networkUsers } from "./network-users";
import { collect, nameOf } from "./shared";

const cidrsOf = (vpc: Vpc) =>
  (vpc.CidrBlockAssociationSet ?? []).filter((c) => c.CidrBlockState?.State === "associated").map((c) => c.CidrBlock ?? "");
const byId = <TItem extends { id: string }>(items: TItem[]) => items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function toRoute(r: Route): TRoute {
  const target = r.NatGatewayId ?? r.GatewayId ?? r.TransitGatewayId ?? r.VpcPeeringConnectionId ?? r.NetworkInterfaceId ?? r.InstanceId ?? r.EgressOnlyInternetGatewayId ?? "";
  const types: [string, TTargetType][] = [
    ["local", "local"],
    ["igw-", "internet-gateway"],
    ["nat-", "nat-gateway"],
    ["vpce-", "endpoint"],
  ];
  return {
    destination: r.DestinationCidrBlock ?? r.DestinationIpv6CidrBlock ?? r.DestinationPrefixListId ?? "",
    target,
    targetType: types.find(([prefix]) => target.startsWith(prefix))?.[1] ?? "other",
    state: r.State ?? "active",
  };
}

/** A route to a deleted gateway stays as a blackhole, so only an active default route counts. */
export function subnetKind(table: TRouteTable | undefined): TSubnetKind {
  const route = table?.routes.find((r) => r.destination === "0.0.0.0/0" && r.state === "active");
  if (!route) return "isolated";
  return route.targetType === "internet-gateway" ? "public" : "private";
}

/** -1 means "any"; it carries no information in the console. */
const portOf = (value: number | undefined) => (value === undefined || value < 0 ? null : value);

function toRule(r: SecurityGroupRule): TSecurityRule {
  return {
    id: r.SecurityGroupRuleId ?? "",
    direction: r.IsEgress ? "outbound" : "inbound",
    protocol: r.IpProtocol ?? "-1",
    fromPort: portOf(r.FromPort),
    toPort: portOf(r.ToPort),
    peer: r.CidrIpv4 ?? r.CidrIpv6 ?? r.ReferencedGroupInfo?.GroupId ?? r.PrefixListId ?? "",
    description: r.Description || null,
  };
}

/** Endpoints and NAT gateways go with the VPC, and instances are listed on their own. */
const isBlocker = (n: NetworkInterface) =>
  !n.Attachment?.InstanceId && n.InterfaceType !== "vpc_endpoint" && n.InterfaceType !== "gateway_load_balancer_endpoint" && n.InterfaceType !== "natGateway";

/** Their interfaces are described as "ELB app/<name>/<id>", the end of the ARN. */
const balancerOf = (description: string, arns: string[]) =>
  description.startsWith("ELB ") ? (arns.find((arn) => arn.endsWith(`:loadbalancer/${description.slice(4)}`)) ?? null) : null;

/** Their interfaces are described as "ElastiCache <cluster>-<node>", where the cluster is a node of a group or stands alone. */
const cacheOf = (description: string, caches: TPlacedCache[]) => {
  const member = /^ElastiCache (.+)-\d{4}$/.exec(description)?.[1];
  return caches.find((c) => member !== undefined && c.memberIds.includes(member)) ?? null;
};

function toEntry(e: NetworkAclEntry): TNaclEntry {
  return {
    direction: e.Egress ? "outbound" : "inbound",
    ruleNumber: e.RuleNumber ?? 0,
    protocol: e.Protocol ?? "-1",
    fromPort: portOf(e.PortRange?.From),
    toPort: portOf(e.PortRange?.To),
    cidr: e.CidrBlock ?? e.Ipv6CidrBlock ?? "",
    action: e.RuleAction ?? "",
  };
}

export async function listVpcs(): Promise<TVpcSummary[]> {
  const { ec2 } = await getClients();
  const [vpcs, subnets] = await Promise.all([
    collect(paginateDescribeVpcs({ client: ec2 }, {}), (p) => p.Vpcs),
    collect(paginateDescribeSubnets({ client: ec2 }, {}), (p) => p.Subnets),
  ]);
  return byId(
    vpcs.map((v) => ({
      id: v.VpcId ?? "",
      name: nameOf(v.Tags),
      cidrs: cidrsOf(v),
      isDefault: v.IsDefault ?? false,
      state: v.State ?? "",
      subnetCount: subnets.filter((s) => s.VpcId === v.VpcId).length,
    })),
  );
}

export async function describeVpc(id: string): Promise<Vpc> {
  const { ec2 } = await getClients();
  const vpc = (await ec2.send(new DescribeVpcsCommand({ VpcIds: [id] }))).Vpcs?.[0];
  if (!vpc) throw new ApiError(404, "VPC_NOT_FOUND", "The VPC does not exist");
  return vpc;
}

/** Everything in the VPC, in one response. Deleted NAT gateways and terminated instances are left out. */
export async function getTopology(id: string): Promise<TTopology> {
  const { ec2 } = await getClients();
  const vpc = await describeVpc(id);
  const client = { client: ec2 };
  const inVpc = { Filters: [{ Name: "vpc-id", Values: [id] }] };
  const attribute = (name: "enableDnsSupport" | "enableDnsHostnames") => ec2.send(new DescribeVpcAttributeCommand({ VpcId: id, Attribute: name }));
  const [support, hostnames, subnets, tables, igws, nats, endpoints, groups, acls, reservations, interfaces, loadBalancers, users, allCaches] = await Promise.all([
    attribute("enableDnsSupport"),
    attribute("enableDnsHostnames"),
    collect(paginateDescribeSubnets(client, inVpc), (p) => p.Subnets),
    collect(paginateDescribeRouteTables(client, inVpc), (p) => p.RouteTables),
    collect(paginateDescribeInternetGateways(client, { Filters: [{ Name: "attachment.vpc-id", Values: [id] }] }), (p) => p.InternetGateways),
    collect(paginateDescribeNatGateways(client, { Filter: inVpc.Filters }), (p) => p.NatGateways),
    collect(paginateDescribeVpcEndpoints(client, inVpc), (p) => p.VpcEndpoints),
    collect(paginateDescribeSecurityGroups(client, inVpc), (p) => p.SecurityGroups),
    collect(paginateDescribeNetworkAcls(client, inVpc), (p) => p.NetworkAcls),
    collect(paginateDescribeInstances(client, inVpc), (p) => p.Reservations),
    collect(paginateDescribeNetworkInterfaces(client, inVpc), (p) => p.NetworkInterfaces),
    listLoadBalancers(id),
    networkUsers(),
    placedCaches(),
  ]);
  const groupIds = groups.map((g) => g.GroupId ?? "");
  const rules = groupIds.length
    ? await collect(paginateDescribeSecurityGroupRules(client, { Filters: [{ Name: "group-id", Values: groupIds }] }), (p) => p.SecurityGroupRules)
    : [];

  const routeTables: TRouteTable[] = tables.map((t) => ({
    id: t.RouteTableId ?? "",
    name: nameOf(t.Tags),
    main: t.Associations?.some((a) => a.Main) ?? false,
    subnetIds: (t.Associations ?? []).flatMap((a) => (a.SubnetId ? [a.SubnetId] : [])),
    routes: (t.Routes ?? []).map(toRoute),
  }));
  const mainTable = routeTables.find((t) => t.main);

  return {
    vpc: {
      id,
      name: nameOf(vpc.Tags),
      cidrs: cidrsOf(vpc),
      isDefault: vpc.IsDefault ?? false,
      state: vpc.State ?? "",
      dnsSupport: support.EnableDnsSupport?.Value ?? false,
      dnsHostnames: hostnames.EnableDnsHostnames?.Value ?? false,
      tags: (vpc.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
    },
    subnets: byId(
      subnets.map((s) => {
        const explicit = routeTables.find((t) => t.subnetIds.includes(s.SubnetId ?? ""));
        const table = explicit ?? mainTable;
        return {
          id: s.SubnetId ?? "",
          name: nameOf(s.Tags),
          cidr: s.CidrBlock ?? "",
          availabilityZone: s.AvailabilityZone ?? "",
          availableIps: s.AvailableIpAddressCount ?? 0,
          autoAssignPublicIp: s.MapPublicIpOnLaunch ?? false,
          kind: subnetKind(table),
          routeTableId: table?.id ?? null,
          explicitRouteTable: explicit !== undefined,
        };
      }),
    ),
    routeTables: byId(routeTables),
    internetGateways: byId(igws.map((g) => ({ id: g.InternetGatewayId ?? "", name: nameOf(g.Tags) }))),
    natGateways: byId(
      nats
        .filter((n) => n.State !== "deleted")
        .map((n) => ({
          id: n.NatGatewayId ?? "",
          name: nameOf(n.Tags),
          state: n.State ?? "",
          subnetId: n.SubnetId ?? "",
          publicIp: n.NatGatewayAddresses?.[0]?.PublicIp ?? null,
        })),
    ),
    endpoints: byId(
      endpoints
        .filter((e) => e.State?.toLowerCase() !== "deleted")
        .map((e) => ({
          id: e.VpcEndpointId ?? "",
          service: e.ServiceName ?? "",
          type: e.VpcEndpointType ?? "",
          state: e.State ?? "",
          routeTableIds: e.RouteTableIds ?? [],
          subnetIds: e.SubnetIds ?? [],
        })),
    ),
    securityGroups: byId(
      groups.map((g) => ({
        id: g.GroupId ?? "",
        name: g.GroupName ?? "",
        description: g.Description ?? "",
        isDefault: g.GroupName === "default",
        rules: byId(rules.filter((r) => r.GroupId === g.GroupId).map(toRule)),
      })),
    ),
    networkAcls: byId(
      acls.map((a) => ({
        id: a.NetworkAclId ?? "",
        name: nameOf(a.Tags),
        isDefault: a.IsDefault ?? false,
        subnetIds: (a.Associations ?? []).map((s) => s.SubnetId ?? ""),
        entries: (a.Entries ?? []).map(toEntry),
      })),
    ),
    instances: byId(
      reservations
        .flatMap((r) => r.Instances ?? [])
        .filter((i) => i.State?.Name !== "terminated")
        .map((i) => ({ id: i.InstanceId ?? "", name: nameOf(i.Tags), state: i.State?.Name ?? "", subnetId: i.SubnetId ?? null })),
    ),
    loadBalancers: loadBalancers.map(({ arn, name, type, scheme, state, zones }) => ({ arn, name, type, scheme, state, subnetIds: zones.map((z) => z.subnetId) })),
    databases: byId(users.filter((u) => u.vpcId === id).flatMap((u) => (u.database ? [u.database] : []))),
    caches: allCaches.filter((c) => c.vpcId === id).map(({ id: cacheId, kind, engine, status, subnetIds }) => ({ id: cacheId, kind, engine, status, subnetIds })),
    blockers: byId([
      ...interfaces.filter(isBlocker).map((n): TBlocker => {
        const description = n.Description ?? "";
        const arn = balancerOf(
          description,
          loadBalancers.map((l) => l.arn),
        );
        const cache = cacheOf(description, allCaches);
        return {
          id: n.NetworkInterfaceId ?? "",
          kind: arn ? "load-balancer" : cache ? "cache" : "interface",
          description,
          loadBalancerArn: arn,
          cache: cache && { id: cache.id, kind: cache.kind },
        };
      }),
      ...users.filter((u) => u.vpcId === id).map(({ id: userId, kind, description }): TBlocker => ({ id: userId, kind, description, loadBalancerArn: null, cache: kind === "serverless-cache" ? { id: userId, kind: "serverless" } : null })),
    ]),
  };
}

export async function listZones(): Promise<TZone[]> {
  const { ec2 } = await getClients();
  const out = await ec2.send(new DescribeAvailabilityZonesCommand({}));
  return (out.AvailabilityZones ?? [])
    .map((z) => ({ name: z.ZoneName ?? "", id: z.ZoneId ?? "" }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}
