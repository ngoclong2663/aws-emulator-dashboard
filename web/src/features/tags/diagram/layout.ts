/**
 * The diagram of a tag's resources, laid out once for both the page and the .drawio download.
 * Pure: the same input always gives the same picture.
 *
 * - VPCs hold a public and a private subnet tier (a tier is public when every subnet's route
 *   table leads to an internet gateway); what sits in no subnet, such as an internet gateway, is
 *   drawn at the VPC's top.
 * - Everything else is outside the VPCs, in columns that follow the links; IAM roles are in an
 *   "Auxiliary services" box, as AWS reference diagrams do.
 * - Some resources are lines or groups, not tiles: subnets (the tiers), a listener and its target
 *   group (the line from load balancer to target), an event source mapping (queue to function).
 */
import { hrefOf, serviceLabel, typeLabel } from "../lib/labels";
import type { TDiagramLink, TDiagramLinkKind, TDiagramNode } from "../types";

export type TCategory = "compute" | "database" | "networking" | "storage" | "integration" | "analytics" | "management" | "security" | "general";
export type TIconKey =
  | "server"
  | "group"
  | "balancer"
  | "database"
  | "cache"
  | "function"
  | "queue"
  | "topic"
  | "bus"
  | "rule"
  | "bucket"
  | "table"
  | "parameter"
  | "secret"
  | "role"
  | "gateway"
  | "cdn"
  | "dns"
  | "api"
  | "files"
  | "stream"
  | "key"
  | "generic";

/** How a resource is drawn: its category, its AWS icon in draw.io, its icon on the page. */
export type TLook = { category: TCategory; aws: string; awsResource?: boolean; icon: TIconKey };

export type TTile = {
  id: string;
  arns: string[];
  title: string;
  sub: string;
  look: TLook;
  href: string | null;
  parent: string;
  x: number;
  y: number;
};
export type TBoxKind = "cloud" | "region" | "vpc" | "public" | "private" | "aux";
export type TBox = { id: string; kind: TBoxKind; label: string; parent: string | null; x: number; y: number; w: number; h: number };
export type TSide = "left" | "right" | "top" | "bottom";
/** A line from one tile to another: it leaves `from` on a side, bends at `points`, and enters `to` on a side. */
export type TLine = { id: string; from: string; to: string; label: string; exit: TSide; entry: TSide; exitAt: number; entryAt: number; points: [number, number][] };
export type TLayout = {
  title: string;
  subtitle: string;
  width: number;
  height: number;
  boxes: TBox[];
  tiles: TTile[];
  lines: TLine[];
  /** Tagged resources drawn as a line or a group, or not at all: "4 security groups". */
  notDrawn: string[];
  /** How many tagged resources the diagram is of. */
  count: number;
};

/** A link to draw. `uses` (a design only): one resource calls another through IAM, drawn like a security group rule. */
export type TLayoutLink = Omit<TDiagramLink, "kind"> & { kind: TDiagramLinkKind | "uses" };
export type TLayoutInput = { nodes: TDiagramNode[]; links: TLayoutLink[] };
/** The title over the picture, and whether tiles link to the resources' pages. */
export type TLayoutOptions = { title: string; subtitle: (count: number, region: string) => string; links: boolean };

/** A tile: the category box, with the icon at (36, 30) and its label under it. */
export const TILE = 120;
export const ICON = 48;
export const ICON_X = 36;
export const ICON_Y = 30;
const GAP_X = 100;
const GAP_Y = 70;
const STEP_X = TILE + GAP_X;
const STEP_Y = TILE + GAP_Y;

const LOOKS: Record<string, TLook> = {
  "ec2:instance": { category: "compute", aws: "ec2", icon: "server" },
  "elasticloadbalancing:loadbalancer": { category: "networking", aws: "elastic_load_balancing", icon: "balancer" },
  "rds:db": { category: "database", aws: "rds", icon: "database" },
  "rds:cluster": { category: "database", aws: "rds", icon: "database" },
  "elasticache:replicationgroup": { category: "database", aws: "elasticache", icon: "cache" },
  "elasticache:cluster": { category: "database", aws: "elasticache", icon: "cache" },
  "elasticache:serverlesscache": { category: "database", aws: "elasticache", icon: "cache" },
  "lambda:function": { category: "compute", aws: "lambda", icon: "function" },
  "sqs:queue": { category: "integration", aws: "sqs", icon: "queue" },
  "events:event-bus": { category: "integration", aws: "eventbridge", icon: "bus" },
  "events:rule": { category: "integration", aws: "eventbridge", icon: "rule" },
  "s3:bucket": { category: "storage", aws: "s3", icon: "bucket" },
  "dynamodb:table": { category: "database", aws: "dynamodb", icon: "table" },
  "ssm:parameter": { category: "management", aws: "systems_manager", icon: "parameter" },
  "secretsmanager:secret": { category: "security", aws: "secrets_manager", icon: "secret" },
  "iam:role": { category: "security", aws: "identity_and_access_management", icon: "role" },
  "ec2:internet-gateway": { category: "networking", aws: "internet_gateway", awsResource: true, icon: "gateway" },
  "ec2:natgateway": { category: "networking", aws: "nat_gateway", awsResource: true, icon: "gateway" },
  "autoscaling:auto-scaling-group": { category: "compute", aws: "auto_scaling2", icon: "group" },
  "sns:topic": { category: "integration", aws: "sns", icon: "topic" },
  "cloudfront:distribution": { category: "networking", aws: "cloudfront", icon: "cdn" },
  "route53:hostedzone": { category: "networking", aws: "route_53", icon: "dns" },
  "apigateway:api": { category: "integration", aws: "api_gateway", icon: "api" },
  "elasticfilesystem:file-system": { category: "storage", aws: "elastic_file_system", icon: "files" },
  "kinesis:stream": { category: "analytics", aws: "kinesis_data_streams", icon: "stream" },
  "kms:key": { category: "security", aws: "key_management_service", icon: "key" },
};
const GENERIC: TLook = { category: "general", aws: "general", icon: "generic" };

/** Drawn as a group or a line, or left out: the table lists them. */
const NOT_TILES = new Set([
  "ec2:vpc",
  "ec2:subnet",
  "ec2:security-group",
  "ec2:route-table",
  "ec2:network-acl",
  "ec2:volume",
  "ec2:network-interface",
  "elasticloadbalancing:listener",
  "elasticloadbalancing:listener-rule",
  "elasticloadbalancing:targetgroup",
  "lambda:event-source-mapping",
  "ec2:launch-template",
  "ec2:elastic-ip",
]);

/** Resources of one type with no line are one tile when there are more than this many. */
const MAX_LOOSE = 3;

const kindOf = (n: Pick<TDiagramNode, "service" | "type">) => `${n.service}:${n.type}`;
const lookOf = (n: TDiagramNode) => LOOKS[kindOf(n)] ?? GENERIC;
const plural = (count: number, word: string) => `${count} ${word.toLowerCase()}${count === 1 ? "" : "s"}`;

/** Lines from the API's links: listener and target become one line from load balancer to target. */
function linesOf(links: TLayoutLink[], drawn: Set<string>) {
  const out: { from: string; to: string; label: string }[] = [];
  const seen = new Set<string>();
  const add = (from: string, to: string, label: string) => {
    const key = `${from}|${to}`;
    if (from === to || !drawn.has(from) || !drawn.has(to) || seen.has(key)) return;
    seen.add(key);
    out.push({ from, to, label });
  };
  const targets = (group: string) => links.filter((l) => l.kind === "target" && l.from === group);
  for (const l of links.filter((l) => l.kind === "listener")) for (const t of targets(l.to)) add(l.from, t.to, l.label);
  for (const l of links) {
    if (l.kind === "trigger") add(l.from, l.to, "triggers");
    if (l.kind === "rule") add(l.from, l.to, "");
    if (l.kind === "target") add(l.from, l.to, "");
    if (l.kind === "subscription") add(l.from, l.to, "subscribes");
    if (l.kind === "origin") add(l.from, l.to, l.label === "default" ? "origin" : `origin ${l.label}`);
    if (l.kind === "alias") add(l.from, l.to, l.label ? `alias, ${l.label}` : "alias");
    if (l.kind === "integration") add(l.from, l.to, l.label === "$default" ? "invokes" : `invokes ${l.label.replace(/^ANY /u, "").replace(/\/\{proxy\+\}$/u, "")}`);
    if (l.kind === "member") add(l.from, l.to, "launches");
    if (l.kind === "encryption") add(l.from, l.to, "encrypts with");
  }
  // A security group rule (or a design's IAM use) draws a line only where nothing else does.
  for (const l of links.filter((l) => l.kind === "network" || l.kind === "uses")) add(l.from, l.to, l.label);
  return out;
}

/** Columns that follow the lines: a tile is right of what links to it, and a tile nothing links to sits just left of its first target. */
function ranksOf(ids: string[], lines: { from: string; to: string }[]): Map<string, number> {
  const inside = new Set(ids);
  const own = lines.filter((l) => inside.has(l.from) && inside.has(l.to));
  const rank = new Map(ids.map((id) => [id, 0]));
  for (let pass = 0; pass < ids.length; pass++) {
    let moved = false;
    for (const l of own) {
      const want = (rank.get(l.from) ?? 0) + 1;
      if (want > (rank.get(l.to) ?? 0) && want < ids.length) {
        rank.set(l.to, want);
        moved = true;
      }
    }
    if (!moved) break;
  }
  for (const id of ids) {
    if (own.some((l) => l.to === id)) continue;
    const next = own.filter((l) => l.from === id).map((l) => rank.get(l.to) ?? 0);
    if (next.length) rank.set(id, Math.max(0, Math.min(...next) - 1));
  }
  return rank;
}

/** The point where a line touches a tile's icon, at `at` (0 to 1) along that side. */
export function anchor(t: { x: number; y: number }, side: TSide, at = 0.5): [number, number] {
  if (side === "left" || side === "right") return [t.x + ICON_X + (side === "right" ? ICON : 0), t.y + ICON_Y + ICON * at];
  return [t.x + ICON_X + ICON * at, t.y + ICON_Y + (side === "bottom" ? ICON : 0)];
}

type TPos = { x: number; y: number };

/** The sides a line leaves and enters by: up or down in the same column, else left or right. */
export function sidesOf(s: TPos, t: TPos): { exit: TSide; entry: TSide } {
  if (s.x === t.x) return t.y > s.y ? { exit: "bottom", entry: "top" } : { exit: "top", entry: "bottom" };
  return t.x > s.x ? { exit: "right", entry: "left" } : { exit: "left", entry: "right" };
}

/**
 * Bends that keep a line in the gaps between tiles: in the same column, through the gap between
 * the rows; to the next column, through the gap before it; further, along the gap under the row
 * (or over the target's row), so it never crosses a tile.
 */
export function route(s: TPos, t: TPos, exitAt = 0.5, entryAt = 0.5): Pick<TLine, "exit" | "entry" | "exitAt" | "entryAt" | "points"> {
  const { exit, entry } = sidesOf(s, t);
  const [sx, sy] = anchor(s, exit, exitAt);
  const [tx, ty] = anchor(t, entry, entryAt);
  if (exit === "bottom" || exit === "top") {
    const lane = exit === "bottom" ? s.y + TILE + GAP_Y / 2 : s.y - GAP_Y / 2;
    return { exit, entry, exitAt, entryAt, points: sx === tx ? [] : [[sx, lane], [tx, lane]] };
  }
  const forward = exit === "right";
  const into = forward ? t.x - GAP_X / 2 : t.x + TILE + GAP_X / 2;
  if (Math.abs(t.x - s.x) <= STEP_X) return { exit, entry, exitAt, entryAt, points: sy === ty ? [] : [[into, sy], [into, ty]] };
  const out = forward ? s.x + TILE + GAP_X / 2 : s.x - GAP_X / 2;
  const lane = t.y > s.y ? t.y - GAP_Y / 2 : t.y < s.y ? t.y + TILE + GAP_Y / 2 : s.y + TILE + GAP_Y / 2;
  return { exit, entry, exitAt, entryAt, points: [[out, sy], [out, lane], [into, lane], [into, ty]] };
}

/** Lines that share a side of a tile leave or enter it at points spread along that side, in the order of the other ends. */
function routeAll(ends: { id: string; from: string; to: string; label: string }[], byId: Map<string, TPos>): TLine[] {
  const sides = ends.map((l) => sidesOf(byId.get(l.from) as TPos, byId.get(l.to) as TPos));
  const spread = (key: (i: number) => string, other: (i: number) => TPos, side: (i: number) => TSide) => {
    const at = new Map<number, number>();
    const groups = new Map<string, number[]>();
    ends.forEach((_, i) => groups.set(key(i), [...(groups.get(key(i)) ?? []), i]));
    for (const list of groups.values()) {
      const along = (i: number) => (side(i) === "left" || side(i) === "right" ? other(i).y : other(i).x);
      list.sort((a, b) => along(a) - along(b) || a - b).forEach((i, n) => at.set(i, (n + 1) / (list.length + 1)));
    }
    return at;
  };
  const exitAt = spread(
    (i) => `${ends[i].from}|${sides[i].exit}`,
    (i) => byId.get(ends[i].to) as TPos,
    (i) => sides[i].exit,
  );
  const entryAt = spread(
    (i) => `${ends[i].to}|${sides[i].entry}`,
    (i) => byId.get(ends[i].from) as TPos,
    (i) => sides[i].entry,
  );
  return ends.map((l, i) => ({ id: l.id, from: l.from, to: l.to, label: l.label, ...route(byId.get(l.from) as TPos, byId.get(l.to) as TPos, exitAt.get(i), entryAt.get(i)) }));
}

type TPlan = { id: string; arns: string[]; title: string; sub: string; look: TLook; href: string | null };

/** A tag's resources, as the emulator holds them. */
export function layoutDiagram(diagram: TLayoutInput, key: string, value: string | null): TLayout {
  return layoutNodes(diagram, {
    title: value === null ? `Resources tagged ${key}` : `Resources tagged ${key} = ${value}`,
    subtitle: (count, region) => `${plural(count, "resource")} in ${region}, as AWS Emulator holds them`,
    links: true,
  });
}

export function layoutNodes(diagram: TLayoutInput, options: TLayoutOptions): TLayout {
  const { nodes, links } = diagram;
  const tilesOf = nodes.filter((n) => !NOT_TILES.has(kindOf(n)));
  const drawnArns = new Set(tilesOf.map((n) => n.arn));
  const rawLines = linesOf(links, drawnArns);
  const linked = new Set(rawLines.flatMap((l) => [l.from, l.to]));

  // Where each resource is: its VPC and tier, from its subnets.
  const subnets = new Map(nodes.filter((n) => kindOf(n) === "ec2:subnet").map((n) => [n.id, n]));
  const vpcOf = (n: TDiagramNode) => n.vpcId ?? n.subnetIds.map((s) => subnets.get(s)?.vpcId).find(Boolean) ?? (n.subnetIds.length ? "" : null);
  const tierOf = (n: TDiagramNode): "strip" | "public" | "private" => {
    if (n.subnetIds.length === 0) return "strip";
    return n.subnetIds.every((s) => subnets.get(s)?.public) ? "public" : "private";
  };

  // Plans: one per resource, except loose resources of one type outside any VPC, when there are many.
  const plans: (TPlan & { node: TDiagramNode })[] = [];
  const loose = new Map<string, TDiagramNode[]>();
  for (const n of tilesOf) {
    const looseKind = !linked.has(n.arn) && vpcOf(n) === null && kindOf(n) !== "iam:role";
    if (looseKind) loose.set(kindOf(n), [...(loose.get(kindOf(n)) ?? []), n]);
  }
  for (const n of tilesOf) {
    const group = loose.get(kindOf(n));
    if (group && group.length > MAX_LOOSE) {
      if (group[0] !== n) continue;
      plans.push({ id: `group-${kindOf(n).replace(/[^a-z0-9]+/giu, "-")}`, arns: group.map((g) => g.arn), title: plural(group.length, typeLabel(n.type)), sub: serviceLabel(n), look: lookOf(n), href: null, node: n });
      continue;
    }
    plans.push({ id: `r${plans.length}`, arns: [n.arn], title: n.name, sub: typeLabel(n.type), look: lookOf(n), href: options.links ? hrefOf(n) : null, node: n });
  }
  const planOfArn = new Map(plans.flatMap((p) => p.arns.map((a) => [a, p.id] as const)));
  const lineEnds = rawLines.map((l) => ({ from: planOfArn.get(l.from) ?? "", to: planOfArn.get(l.to) ?? "", label: l.label }));

  const boxes: TBox[] = [];
  const tiles: TTile[] = [];
  const place = (p: TPlan, parent: string, x: number, y: number) => tiles.push({ id: p.id, arns: p.arns, title: p.title, sub: p.sub, look: p.look, href: p.href, parent, x, y });

  // The title is above the AWS Cloud box; the region box is in it, and everything in the region.
  const LEFT = 40;
  const CLOUD_Y = 140;
  const startX = LEFT + 20 + 30;
  const startY = CLOUD_Y + 40 + 50;

  // VPCs, stacked.
  const vpcIds = [...new Set(plans.map((p) => vpcOf(p.node)).filter((v): v is string => v !== null))].sort();
  const vpcNames = new Map(nodes.filter((n) => kindOf(n) === "ec2:vpc").map((n) => [n.id, n.name]));
  let y = startY;
  let right = startX;
  for (const vpc of vpcIds) {
    const inVpc = plans.filter((p) => vpcOf(p.node) === vpc);
    const rank = ranksOf(
      inVpc.map((p) => p.id),
      lineEnds,
    );
    const tiers = (["strip", "public", "private"] as const).map((tier) => {
      const list = inVpc.filter((p) => tierOf(p.node) === tier).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
      let col = -1;
      return { tier, cols: list.map((p) => ({ p, col: (col = Math.max(rank.get(p.id) ?? 0, col + 1)) })) };
    });
    const ncol = Math.max(1, ...tiers.flatMap((t) => t.cols.map((c) => c.col + 1)));
    const vpcId = `vpc-${boxes.length}`;
    const w = 40 + 40 + ncol * TILE + (ncol - 1) * GAP_X;
    const vx = startX;
    const vy = y;
    let cur = vy + 40;
    const vpcBox: TBox = { id: vpcId, kind: "vpc", label: vpc ? `${vpcNames.get(vpc) ?? "VPC"} (${vpc})` : "VPC", parent: "cloud", x: vx, y: vy, w, h: 0 };
    boxes.push(vpcBox);
    for (const t of tiers) {
      if (t.cols.length === 0) continue;
      if (t.tier === "strip") {
        for (const { p, col } of t.cols) place(p, vpcId, vx + 40 + col * STEP_X, cur);
        cur += TILE + 30;
        continue;
      }
      const names = [...new Set(t.cols.flatMap(({ p }) => p.node.subnetIds))].map((s) => subnets.get(s)?.name ?? s).sort();
      const id = `${vpcId}-${t.tier}`;
      boxes.push({ id, kind: t.tier, label: `${t.tier === "public" ? "Public" : "Private"} subnets: ${names.join(", ")}`, parent: vpcId, x: vx + 20, y: cur, w: w - 40, h: 40 + TILE + 20 });
      for (const { p, col } of t.cols) place(p, id, vx + 40 + col * STEP_X, cur + 40);
      cur += 40 + TILE + 20 + 30;
    }
    vpcBox.h = cur - 30 + 20 - vy;
    y = vy + vpcBox.h + 60;
    right = Math.max(right, vx + w);
  }

  // Outside the VPCs: linked tiles in columns, then loose ones, then IAM in its own box.
  const outside = plans.filter((p) => vpcOf(p.node) === null);
  const ox = vpcIds.length ? right + 100 : startX;
  let bottom = vpcIds.length ? y - 60 : startY;
  const aux = outside.filter((p) => kindOf(p.node) === "iam:role");
  const rest = outside.filter((p) => kindOf(p.node) !== "iam:role");
  const isLinked = (p: TPlan) => lineEnds.some((l) => l.from === p.id || l.to === p.id);
  const flow = rest.filter(isLinked);
  const loosePlans = rest.filter((p) => !isLinked(p));
  const rank = ranksOf(
    flow.map((p) => p.id),
    lineEnds,
  );
  const columns: TPlan[][] = [];
  for (const p of flow) (columns[rank.get(p.id) ?? 0] ??= []).push(p);
  // Order each column by where what links to it is, so lines run straight.
  const rowOf = new Map<string, number>();
  columns.forEach((col, c) => {
    if (c > 0) {
      const from = (p: TPlan) => {
        const rows = lineEnds.filter((l) => l.to === p.id && rowOf.has(l.from)).map((l) => rowOf.get(l.from) ?? 0);
        return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : Number.MAX_SAFE_INTEGER;
      };
      col.sort((a, b) => from(a) - from(b));
    }
    col.forEach((p, row) => {
      rowOf.set(p.id, row);
      place(p, "cloud", ox + c * STEP_X, startY + row * STEP_Y);
    });
  });
  const flowRows = Math.max(0, ...columns.map((c) => c?.length ?? 0));
  const perRow = Math.max(3, columns.length);
  const looseY = startY + flowRows * STEP_Y;
  loosePlans.forEach((p, i) => place(p, "cloud", ox + (i % perRow) * STEP_X, looseY + Math.floor(i / perRow) * STEP_Y));
  const looseRows = Math.ceil(loosePlans.length / perRow);
  let outsideBottom = looseY + looseRows * STEP_Y - GAP_Y;
  let outsideRight = ox + (outside.length ? (Math.max(columns.length, Math.min(perRow, loosePlans.length || 1)) - 1) * STEP_X + TILE : 0);
  if (aux.length) {
    const ay = (flowRows || looseRows ? outsideBottom : startY - GAP_Y) + 50;
    const per = Math.max(1, Math.min(aux.length, perRow));
    const w = 40 + per * TILE + (per - 1) * GAP_X;
    const h = 40 + Math.ceil(aux.length / per) * STEP_Y - GAP_Y + 20;
    boxes.push({ id: "aux", kind: "aux", label: "Auxiliary services", parent: "cloud", x: ox, y: ay, w, h });
    aux.forEach((p, i) => place(p, "aux", ox + 20 + (i % per) * STEP_X, ay + 40 + Math.floor(i / per) * STEP_Y));
    outsideBottom = ay + h;
    outsideRight = Math.max(outsideRight, ox + w);
  }
  if (outside.length) bottom = Math.max(bottom, outsideBottom);
  right = Math.max(right, outside.length ? outsideRight : right);

  const regionName = nodes.map((n) => n.arn.split(":")[3]).find(Boolean) ?? "us-east-1";
  const region: TBox = { id: "region", kind: "region", label: regionName, parent: "cloud", x: startX - 30, y: startY - 50, w: right + 30 - (startX - 30), h: bottom + 30 - (startY - 50) };
  const cloud: TBox = { id: "cloud", kind: "cloud", label: "AWS Cloud", parent: null, x: LEFT, y: CLOUD_Y, w: region.w + 40, h: region.h + 60 };
  boxes.unshift(cloud, region);

  const byId = new Map(tiles.map((t) => [t.id, t]));
  const lines = routeAll(
    lineEnds.filter((l) => byId.has(l.from) && byId.has(l.to)).map((l, i) => ({ id: `line-${i}`, ...l })),
    byId,
  );

  const counts = new Map<string, number>();
  for (const n of nodes) if (NOT_TILES.has(kindOf(n))) counts.set(n.type, (counts.get(n.type) ?? 0) + 1);
  const notDrawn = [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([type, count]) => plural(count, typeLabel(type)));

  const width = cloud.x + cloud.w + LEFT;
  return {
    title: options.title,
    subtitle: options.subtitle(nodes.length, regionName),
    width,
    height: cloud.y + cloud.h + 40,
    boxes,
    tiles,
    lines,
    notDrawn,
    count: nodes.length,
  };
}
