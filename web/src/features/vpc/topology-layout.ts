import { cacheHref } from "@/features/elasticache/lib/status";
import { loadBalancerHref } from "@/features/elb/lib/arn";
import { databaseHref } from "@/features/rds/lib/status";

import type { TRouteTable, TSubnet, TTopology } from "./types";

export type TNode = { id: string; title: string; detail: string; x: number; y: number };
export type TSubnetNode = TNode & { kind: TSubnet["kind"]; chips: TChip[] };
/** Something inside a subnet. A load balancer has one chip in each of its subnets, and a database or a cache in each it may live in. */
export type TChip = { id: string; kind: "load-balancer" | "database" | "cache" | "instance"; href: string; title: string; state: string; x: number; y: number };
export type TEdge = { key: string; from: string; to: string; path: string; style: "solid" | "dashed" | "broken" };
export type TLayout = {
  width: number;
  height: number;
  zones: { name: string; y: number; height: number }[];
  subnets: TSubnetNode[];
  tables: TNode[];
  gateways: TNode[];
  edges: TEdge[];
};

export const NODE = { width: 250, height: 46 };
const COLUMN = [16, 366, 716];
const ROW = 58;
export const CHIP = { width: 222, height: 22 };
const CHIP_ROW = 26;
const ZONE_LABEL = 26;
const ZONE_GAP = 14;
const TOP = 34;

const label = (name: string | null, id: string) => name ?? id;
/** Public at the top of each zone, isolated at the bottom. */
const KIND_ORDER: Record<TSubnet["kind"], string> = { public: "0", private: "1", isolated: "2" };
const sortKey = (s: TSubnet) => KIND_ORDER[s.kind] + label(s.name, s.id);

/** Columns: subnets grouped by zone, route tables, gateways. Pure, so the drawing stays declarative. */
export function layoutTopology(t: TTopology): TLayout {
  const zoneNames = [...new Set(t.subnets.map((s) => s.availabilityZone))].sort();
  const zones: TLayout["zones"] = [];
  const subnets: TSubnetNode[] = [];
  let y = TOP;
  for (const name of zoneNames) {
    const members = t.subnets.filter((s) => s.availabilityZone === name).sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
    const top = y;
    y += ZONE_LABEL;
    for (const s of members) {
      const below = y + NODE.height + 4;
      const chips = [
        ...t.loadBalancers.filter((l) => l.subnetIds.includes(s.id)).map((l) => ({ id: l.arn, kind: "load-balancer" as const, href: loadBalancerHref(l.arn), title: l.name, state: l.state })),
        ...t.databases.filter((d) => d.subnetIds.includes(s.id)).map((d) => ({ id: `${d.cluster} ${d.id}`, kind: "database" as const, href: databaseHref(d.id, d.cluster), title: d.id, state: d.status })),
        ...t.caches.filter((c) => c.subnetIds.includes(s.id)).map((c) => ({ id: `${c.kind} ${c.id}`, kind: "cache" as const, href: cacheHref(c.kind, c.id), title: c.id, state: c.status })),
        ...t.instances.filter((i) => i.subnetId === s.id).map((i) => ({ id: i.id, kind: "instance" as const, href: `/ec2/instances/${i.id}`, title: label(i.name, i.id), state: i.state })),
      ].map((chip, n) => ({ ...chip, x: COLUMN[0] + NODE.width - CHIP.width, y: below + n * CHIP_ROW }));
      subnets.push({ id: s.id, title: label(s.name, s.id), detail: `${s.cidr} · ${s.kind}`, kind: s.kind, x: COLUMN[0], y, chips });
      y += ROW + chips.length * CHIP_ROW;
    }
    zones.push({ name, y: top, height: y - top });
    y += ZONE_GAP;
  }

  const column = <TItem extends { id: string }>(items: TItem[], x: number, text: (item: TItem) => [string, string]): TNode[] =>
    items.map((item, i) => ({ id: item.id, title: text(item)[0], detail: text(item)[1], x, y: TOP + ZONE_LABEL + i * ROW }));
  const routesOf = (r: TRouteTable) => `${r.routes.length} ${r.routes.length === 1 ? "route" : "routes"}${r.main ? " · main" : ""}`;
  const tables = column(t.routeTables, COLUMN[1], (r) => [label(r.name, r.id), routesOf(r)]);
  const gateways = column(
    [
      ...t.internetGateways.map((g) => ({ id: g.id, name: g.name, detail: "Internet gateway" })),
      ...t.natGateways.map((n) => ({ id: n.id, name: n.name, detail: `NAT gateway · ${n.state}` })),
      ...t.endpoints.map((e) => ({ id: e.id, name: e.service.split(".").at(-1) ?? null, detail: `${e.type} endpoint` })),
    ],
    COLUMN[2],
    (g) => [label(g.name, g.id), g.detail],
  );

  const nodes = new Map([...subnets, ...tables, ...gateways].map((n) => [n.id, n]));
  const edges: TEdge[] = [];
  const connect = (from: string, to: string, style: TEdge["style"]) => {
    const a = nodes.get(from);
    const b = nodes.get(to);
    if (!a || !b || edges.some((e) => e.from === from && e.to === to)) return;
    const [x1, y1, x2, y2] = [a.x + NODE.width, a.y + NODE.height / 2, b.x, b.y + NODE.height / 2];
    const bend = (x2 - x1) / 2;
    edges.push({ key: `${from}>${to}`, from, to, style, path: `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}` });
  };
  for (const s of t.subnets) if (s.routeTableId) connect(s.id, s.routeTableId, s.explicitRouteTable ? "solid" : "dashed");
  for (const r of t.routeTables) for (const route of r.routes) connect(r.id, route.target, route.state === "active" ? "solid" : "broken");

  const bottom = Math.max(y, ...[...tables, ...gateways].map((n) => n.y + ROW));
  return { width: COLUMN[2] + NODE.width + 16, height: bottom + 4, zones, subnets, tables, gateways, edges };
}

/** What lights up with a node: everything up and down its connections. */
export function connectedTo(layout: TLayout, id: string): Set<string> {
  const lit = new Set([id]);
  const follow = (start: string, key: "from" | "to") => {
    const other = key === "from" ? "to" : "from";
    for (const edge of layout.edges.filter((e) => e[key] === start)) {
      lit.add(edge.key);
      lit.add(edge[other]);
      follow(edge[other], key);
    }
  };
  follow(id, "from");
  follow(id, "to");
  return lit;
}
