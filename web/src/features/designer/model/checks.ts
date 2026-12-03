import { connectionRule, MAX_COMPONENTS, type TDesign } from "./design";

/** An error stops the Terraform; a warning only tells. `component` is the ID it belongs to. */
export type TProblem = { level: "error" | "warning"; component: string | null; message: string };

const OUTSIDE = new Set(["queue", "table", "bucket", "bus", "parameter", "secret"]);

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
    if (c.kind === "parameter" && c.options.refersTo !== null && !byId.has(c.options.refersTo)) {
      problems.push({ level: "error", component: c.id, message: `${c.name} refers to ${nameOf(c.options.refersTo)}, which isn't in the design.` });
    }
  }
  return problems;
}
