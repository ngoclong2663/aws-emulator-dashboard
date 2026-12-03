import "server-only";

import { paginateDescribeInstances, paginateDescribeRouteTables, paginateDescribeSecurityGroups, paginateDescribeSubnets, type IpPermission } from "@aws-sdk/client-ec2";
import { DescribeTargetHealthCommand, paginateDescribeListeners, paginateDescribeLoadBalancers, paginateDescribeRules, type Action } from "@aws-sdk/client-elastic-load-balancing-v2";
import { paginateListEventSourceMappings, paginateListFunctions } from "@aws-sdk/client-lambda";
import { paginateDescribeDBClusters, paginateDescribeDBInstances, paginateDescribeDBSubnetGroups } from "@aws-sdk/client-rds";

import type { TDiagramLink, TDiagramLinkKind, TDiagramNode, TTagDiagram } from "@/features/tags/types";
import { getClients } from "@/server/emulator/clients";
import { cacheClusters, replicationGroups, serverlessCaches, subnetGroups } from "@/server/elasticache/shared";
import { targetsOf } from "@/server/events/shared";
import { collect } from "@/server/vpc/shared";

import { listTaggedResources } from "./resources";
import { order, parseArn } from "./rules";

/** Where a resource sits: its subnets and security groups. */
type TPlace = { subnetIds: string[]; groupIds: string[] };

const keyOf = (service: string, type: string, id: string) => `${service}|${type}|${id}`;
const sorted = (list: (string | undefined)[]) => [...new Set(list.filter((s): s is string => Boolean(s)))].sort(order);

/** A security group rule as a label: "TCP 5432", "TCP 80-90", "All traffic". */
export function permissionLabel(p: IpPermission): string {
  const protocol = p.IpProtocol ?? "";
  if (protocol === "-1") return "All traffic";
  const name = protocol.toUpperCase();
  if (p.FromPort === undefined || p.FromPort === -1) return name;
  return p.FromPort === p.ToPort || p.ToPort === undefined ? `${name} ${p.FromPort}` : `${name} ${p.FromPort}-${p.ToPort}`;
}

/** The target groups an action forwards to. */
export const forwardsTo = (actions: Action[] | undefined) =>
  (actions ?? []).flatMap((a) => (a.Type === "forward" ? [a.TargetGroupArn, ...(a.ForwardConfig?.TargetGroups ?? []).map((t) => t.TargetGroupArn)] : []));

/** The tagged resources with where they sit and how they link: subnets, listeners, targets, triggers, rules, security group rules. */
export async function tagDiagram(key: string, value: string | undefined): Promise<TTagDiagram> {
  const resources = await listTaggedResources(key, value);
  const byKey = new Map(resources.map((r) => [keyOf(r.service, r.type, r.id), r.arn]));
  const nodeOf = (service: string, type: string, id: string | undefined) => (id ? byKey.get(keyOf(service, type, id)) : undefined);
  const nodeOfArn = (arn: string | undefined) => {
    if (!arn) return undefined;
    const p = parseArn(arn);
    return nodeOf(p.service, p.type, p.id);
  };
  const ofType = (service: string, type: string) => resources.filter((r) => r.service === service && r.type === type);
  const has = (service: string, ...types: string[]) => types.some((t) => ofType(service, t).length > 0);

  const places = new Map<string, TPlace>();
  const place = (arn: string | undefined, subnetIds: (string | undefined)[], groupIds: (string | undefined)[]) => {
    if (arn) places.set(arn, { subnetIds: sorted(subnetIds), groupIds: sorted(groupIds) });
  };
  const subnets = new Map<string, { zone: string | null; public: boolean }>();
  const links: TDiagramLink[] = [];
  const link = (from: string | undefined, to: string | undefined, kind: TDiagramLinkKind, label = "") => {
    if (from && to && from !== to) links.push({ from, to, kind, label });
  };

  const { ec2, elb, rds, lambda } = await getClients();
  const work: Promise<unknown>[] = [];

  if (has("ec2", "subnet"))
    work.push(
      (async () => {
        const [all, tables] = await Promise.all([
          collect(paginateDescribeSubnets({ client: ec2 }, {}), (p) => p.Subnets),
          collect(paginateDescribeRouteTables({ client: ec2 }, {}), (p) => p.RouteTables),
        ]);
        const toInternet = (t: (typeof tables)[number]) => (t.Routes ?? []).some((r) => r.GatewayId?.startsWith("igw-"));
        for (const s of all) {
          // A subnet without a table of its own uses its VPC's main table.
          const table =
            tables.find((t) => t.Associations?.some((a) => a.SubnetId === s.SubnetId)) ?? tables.find((t) => t.VpcId === s.VpcId && t.Associations?.some((a) => a.Main));
          if (s.SubnetId) subnets.set(s.SubnetId, { zone: s.AvailabilityZone ?? null, public: table ? toInternet(table) : false });
        }
      })(),
    );

  if (has("ec2", "instance"))
    work.push(
      collect(paginateDescribeInstances({ client: ec2 }, {}), (p) => p.Reservations).then((all) =>
        all.flatMap((r) => r.Instances ?? []).forEach((i) => place(nodeOf("ec2", "instance", i.InstanceId), [i.SubnetId], (i.SecurityGroups ?? []).map((g) => g.GroupId))),
      ),
    );

  if (has("elasticloadbalancing", "loadbalancer"))
    work.push(
      (async () => {
        const all = await collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers);
        await Promise.all(
          all.map(async (lb) => {
            const from = nodeOfArn(lb.LoadBalancerArn);
            if (!from) return;
            place(from, (lb.AvailabilityZones ?? []).map((z) => z.SubnetId), lb.SecurityGroups ?? []);
            const listeners = await collect(paginateDescribeListeners({ client: elb }, { LoadBalancerArn: lb.LoadBalancerArn }), (p) => p.Listeners);
            await Promise.all(
              listeners.map(async (l) => {
                const rules = await collect(paginateDescribeRules({ client: elb }, { ListenerArn: l.ListenerArn }), (p) => p.Rules);
                const label = l.Port ? `${l.Protocol ?? ""} :${l.Port}`.trim() : (l.Protocol ?? "");
                for (const tg of [...forwardsTo(l.DefaultActions), ...rules.flatMap((r) => forwardsTo(r.Actions))]) link(from, nodeOfArn(tg), "listener", label);
              }),
            );
          }),
        );
      })(),
    );

  if (has("elasticloadbalancing", "targetgroup"))
    work.push(
      Promise.all(
        ofType("elasticloadbalancing", "targetgroup").map(async (tg) => {
          const out = await elb.send(new DescribeTargetHealthCommand({ TargetGroupArn: tg.arn }));
          for (const t of out.TargetHealthDescriptions ?? []) {
            const id = t.Target?.Id ?? "";
            link(tg.arn, id.startsWith("arn:") ? nodeOfArn(id) : nodeOf("ec2", "instance", id), "target", t.Target?.Port ? `port ${t.Target.Port}` : "");
          }
        }),
      ),
    );

  if (has("rds", "db", "cluster"))
    work.push(
      (async () => {
        const [instances, clusters, groups] = await Promise.all([
          collect(paginateDescribeDBInstances({ client: rds }, {}), (p) => p.DBInstances),
          collect(paginateDescribeDBClusters({ client: rds }, {}), (p) => p.DBClusters),
          collect(paginateDescribeDBSubnetGroups({ client: rds }, {}), (p) => p.DBSubnetGroups),
        ]);
        const subnetsOf = (name: string | undefined) => (groups.find((g) => g.DBSubnetGroupName === name)?.Subnets ?? []).map((s) => s.SubnetIdentifier);
        for (const i of instances)
          place(nodeOfArn(i.DBInstanceArn), subnetsOf(i.DBSubnetGroup?.DBSubnetGroupName), (i.VpcSecurityGroups ?? []).map((g) => g.VpcSecurityGroupId));
        for (const c of clusters) place(nodeOfArn(c.DBClusterArn), subnetsOf(c.DBSubnetGroup), (c.VpcSecurityGroups ?? []).map((g) => g.VpcSecurityGroupId));
      })(),
    );

  if (has("elasticache", "replicationgroup", "cluster", "serverlesscache"))
    work.push(
      (async () => {
        const [groups, clusters, serverless, subnetGroupList] = await Promise.all([replicationGroups(), cacheClusters(), serverlessCaches(), subnetGroups()]);
        const subnetsOf = (name: string | undefined) => (subnetGroupList.find((g) => g.CacheSubnetGroupName === name)?.Subnets ?? []).map((s) => s.SubnetIdentifier);
        const network = (list: typeof clusters) => ({
          subnetIds: list.flatMap((c) => subnetsOf(c.CacheSubnetGroupName)),
          groupIds: list.flatMap((c) => (c.SecurityGroups ?? []).map((g) => g.SecurityGroupId)),
        });
        for (const g of groups) {
          const n = network(clusters.filter((c) => c.ReplicationGroupId === g.ReplicationGroupId));
          place(nodeOfArn(g.ARN), n.subnetIds, n.groupIds);
        }
        for (const c of clusters.filter((c) => !c.ReplicationGroupId)) {
          const n = network([c]);
          place(nodeOfArn(c.ARN), n.subnetIds, n.groupIds);
        }
        for (const s of serverless) place(nodeOfArn(s.ARN), s.SubnetIds ?? [], s.SecurityGroupIds ?? []);
      })(),
    );

  if (has("lambda", "function"))
    work.push(
      collect(paginateListFunctions({ client: lambda }, {}), (p) => p.Functions).then((all) =>
        all.forEach((f) => {
          if (f.VpcConfig?.SubnetIds?.length) place(nodeOfArn(f.FunctionArn), f.VpcConfig.SubnetIds, f.VpcConfig.SecurityGroupIds ?? []);
        }),
      ),
      collect(paginateListEventSourceMappings({ client: lambda }, {}), (p) => p.EventSourceMappings).then((all) =>
        all.forEach((m) => link(nodeOfArn(m.EventSourceArn), nodeOfArn(m.FunctionArn), "trigger")),
      ),
    );

  if (has("events", "rule"))
    work.push(
      Promise.all(
        ofType("events", "rule").map(async (rule) => {
          // rule/name is on the default bus, rule/bus/name on a bus of its own.
          const cut = rule.id.lastIndexOf("/");
          const bus = cut === -1 ? "default" : rule.id.slice(0, cut);
          link(nodeOf("events", "event-bus", bus), rule.arn, "rule");
          for (const t of await targetsOf(bus, rule.id.slice(cut + 1))) link(rule.arn, nodeOfArn(t.Arn), "target");
        }),
      ),
    );

  await Promise.all(work);

  // A security group rule that lets group A in to group B links what has A to what has B.
  const groupIds = sorted([...places.values()].flatMap((p) => p.groupIds));
  if (groupIds.length) {
    const groups = await collect(paginateDescribeSecurityGroups({ client: ec2 }, { GroupIds: groupIds }), (p) => p.SecurityGroups);
    const holders = (groupId: string | undefined) => [...places].filter(([, p]) => groupId && p.groupIds.includes(groupId)).map(([arn]) => arn);
    for (const g of groups)
      for (const permission of g.IpPermissions ?? [])
        for (const pair of permission.UserIdGroupPairs ?? []) for (const from of holders(pair.GroupId)) for (const to of holders(g.GroupId)) link(from, to, "network", permissionLabel(permission));
  }

  const nodes: TDiagramNode[] = resources.map((r) => {
    const subnet = r.service === "ec2" && r.type === "subnet" ? subnets.get(r.id) : undefined;
    const { arn, service, type, id, name, vpcId } = r;
    return { arn, service, type, id, name, vpcId, subnetIds: places.get(r.arn)?.subnetIds ?? [], zone: subnet?.zone ?? null, public: subnet ? subnet.public : null };
  });
  const unique = new Map(links.map((l) => [JSON.stringify([l.from, l.to, l.kind, l.label]), l]));
  const sortedLinks = [...unique.entries()].sort(([a], [b]) => order(a, b)).map(([, l]) => l);
  return { nodes, links: sortedLinks };
}
