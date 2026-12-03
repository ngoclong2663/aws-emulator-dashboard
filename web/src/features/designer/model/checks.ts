import { HAS_ADDRESS } from "../lib/fields";
import { connectionRule, MAX_COMPONENTS, type TComponent, type TDesign } from "./design";
import { needsVpc } from "./to-diagram";

/** An error stops the Terraform; a warning only tells. `component` is the ID it belongs to. */
export type TProblem = { level: "error" | "warning"; component: string | null; message: string };

const OUTSIDE = new Set(["queue", "table", "bucket", "bus", "parameter", "secret"]);

/** What AWS refuses in a name that the design's own rules allow. */
function nameProblem(c: TComponent): string | null {
  const n = c.name;
  if (c.kind === "balancer" && n.length > 32) return `${n}: a load balancer's name has at most 32 characters.`;
  if (c.kind === "cache" && n.length > 40) return `${n}: a cache's name has at most 40 characters.`;
  if ((c.kind === "database" || c.kind === "cache") && n.includes("--")) return `${n}: a database or cache name can't have two dashes in a row.`;
  if (needsVpc(c) && n.startsWith("sg-")) {
    return `${n}: its security group would be named ${n}, and AWS refuses names that start with sg-.`;
  }
  if (c.kind === "bucket" && (/^(xn--|sthree-)/u.test(n) || /(-s3alias|--ol-s3|--x-s3)$/u.test(n))) return `${n}: S3 keeps names that start with xn-- or sthree-, or end with -s3alias, --ol-s3 or --x-s3.`;
  return null;
}

/**
 * A loop of security groups that let each other in (A connects to B, B to A; or through
 * balancers), as component names from where it starts back to it. Terraform refuses such a loop
 * when the rules are written inside the groups, as a design's are. Null without one.
 */
function securityGroupLoop(design: TDesign): string[] | null {
  const byId = new Map(design.components.map((c) => [c.id, c]));
  // to's group names from's group: a balancer forwarding to an instance, or an instance or in-VPC function that connects to an instance, balancer, database or cache.
  const names = new Map<string, string[]>();
  for (const k of design.connections) {
    const from = byId.get(k.from);
    const to = byId.get(k.to);
    if (!from || !to) continue;
    const forwards = from.kind === "balancer" && to.kind === "instance";
    const calls = (from.kind === "instance" || (from.kind === "function" && from.options.inVpc)) && ["instance", "balancer", "database", "cache"].includes(to.kind);
    if (forwards || calls) names.set(to.id, [...(names.get(to.id) ?? []), from.id]);
  }
  const state = new Map<string, "open" | "done">();
  const path: string[] = [];
  const visit = (id: string): string[] | null => {
    if (state.get(id) === "open") return [...path.slice(path.indexOf(id)), id];
    if (state.get(id) === "done") return null;
    state.set(id, "open");
    path.push(id);
    for (const next of names.get(id) ?? []) {
      const loop = visit(next);
      if (loop) return loop;
    }
    path.pop();
    state.set(id, "done");
    return null;
  };
  for (const c of design.components) {
    const loop = visit(c.id);
    if (loop) return loop.map((id) => byId.get(id)?.name ?? id);
  }
  return null;
}

/** What is wrong with a design, in the order of its components. */
export function checkDesign(design: TDesign): TProblem[] {
  const problems: TProblem[] = [];
  const byId = new Map(design.components.map((c) => [c.id, c]));
  const nameOf = (id: string) => byId.get(id)?.name ?? id;

  if (design.components.length > MAX_COMPONENTS) problems.push({ level: "error", component: null, message: `A design holds at most ${MAX_COMPONENTS} components.` });

  const seen = new Map<string, string>();
  for (const c of design.components) {
    const first = seen.get(c.name);
    if (first !== undefined) problems.push({ level: "error", component: c.id, message: `Two components are named ${c.name}.` });
    else seen.set(c.name, c.id);
  }
  if (new Set(design.components.map((c) => c.id)).size !== design.components.length) problems.push({ level: "error", component: null, message: "Two components have the same ID." });

  for (const c of design.components) {
    const problem = nameProblem(c);
    if (problem) problems.push({ level: "error", component: c.id, message: problem });
    if (c.kind === "queue" && c.options.deadLetter && design.components.some((o) => o.kind === "queue" && o.name === `${c.name}-dlq`)) {
      problems.push({ level: "error", component: c.id, message: `${c.name}'s dead-letter queue would be named ${c.name}-dlq, like another queue.` });
    }
  }

  const pairs = new Set<string>();
  for (const k of design.connections) {
    const from = byId.get(k.from);
    const to = byId.get(k.to);
    if (!from || !to) {
      problems.push({ level: "error", component: null, message: `A connection names a component that isn't in the design (${k.from} → ${k.to}).` });
      continue;
    }
    if (!connectionRule(from.kind, to.kind)) problems.push({ level: "error", component: from.id, message: `${from.name} can't connect to ${to.name}.` });
    if (pairs.has(`${k.from}|${k.to}`)) problems.push({ level: "error", component: from.id, message: `${from.name} connects to ${to.name} twice.` });
    pairs.add(`${k.from}|${k.to}`);
  }

  const loop = securityGroupLoop(design);
  if (loop)
    problems.push({
      level: "error",
      component: null,
      message: `${loop.join(" ← ")}: these security groups let each other in, in a loop, which Terraform can't make. Remove one of the connections.`,
    });

  for (const c of design.components) {
    const out = design.connections.filter((k) => k.from === c.id).map((k) => byId.get(k.to)).filter((t) => t !== undefined);
    if (c.kind === "balancer" && !out.some((t) => t.kind === "instance" || t.kind === "function")) {
      problems.push({ level: "error", component: c.id, message: `${c.name} has no target: connect it to an instance or a function.` });
    }
    if (c.kind === "function" && c.options.inVpc) {
      const reached = out.filter((t) => OUTSIDE.has(t.kind)).map((t) => t.name);
      if (reached.length) {
        problems.push({
          level: "warning",
          component: c.id,
          message: `${c.name} is in the VPC and uses ${reached.join(", ")}. That works in the emulator; on AWS it needs a NAT gateway or a VPC endpoint, which designs don't make yet.`,
        });
      }
    }
    if (c.kind === "function" && !c.options.inVpc) {
      // An internet-facing balancer is reached from anywhere; the rest only from inside the VPC.
      const unreachable = out.filter((t) => t.kind === "database" || t.kind === "cache" || t.kind === "instance" || (t.kind === "balancer" && t.options.scheme === "internal")).map((t) => t.name);
      if (unreachable.length) problems.push({ level: "error", component: c.id, message: `${c.name} connects to ${unreachable.join(", ")}: put it in the VPC to reach them.` });
    }
    if (c.kind === "table" && c.options.sortKey === c.options.partitionKey) {
      problems.push({ level: "error", component: c.id, message: `${c.name}: the sort key can't be the partition key.` });
    }
    if (c.kind === "parameter") {
      const { refersTo, value, path } = c.options;
      const target = refersTo === null ? undefined : byId.get(refersTo);
      if (refersTo !== null && !target) problems.push({ level: "error", component: c.id, message: `${c.name} refers to ${nameOf(refersTo)}, which isn't in the design.` });
      else if (target && (target.id === c.id || !HAS_ADDRESS[target.kind])) problems.push({ level: "error", component: c.id, message: `${c.name} can't hold ${target.name}: it has no address.` });
      if (refersTo === null && value === "") problems.push({ level: "error", component: c.id, message: `${c.name} has no value: write a text, or pick a component.` });
      if (/^\/(aws|ssm)(\/|$)/iu.test(path)) problems.push({ level: "error", component: c.id, message: `${c.name}: paths under /aws and /ssm are kept by AWS.` });
      const first = design.components.find((o) => o.kind === "parameter" && o.options.path === path);
      if (first && first.id !== c.id) problems.push({ level: "error", component: c.id, message: `${c.name} has the same path as ${first.name} (${path}).` });
    }
  }
  return problems;
}
