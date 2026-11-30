import type { TStatus } from "@/components/console/StatusIndicator";

import type { TListener, TLoadBalancer, TTarget } from "../types";

export const balancerStatus = (state: string): TStatus => (state === "active" ? "success" : state === "provisioning" ? "pending" : "error");

const sentence = (text: string) => (text ? text[0].toUpperCase() + text.slice(1).replace(/[-_]/g, " ") : "-");
export const stateText = sentence;

/**
 * The emulator never reaches a target, so every target in use ends up unhealthy for one of these reasons
 * (measured: ALB, NLB). That says nothing about the target, so it isn't shown as a failure.
 */
const UNREACHABLE = ["Target.Timeout", "Target.FailedHealthChecks"];

export function targetStatus(t: TTarget): { type: TStatus; text: string } {
  if (t.state === "unhealthy" && UNREACHABLE.includes(t.reason ?? "")) return { type: "stopped", text: "Not reachable in the emulator" };
  if (t.state === "healthy") return { type: "success", text: "Healthy" };
  if (t.state === "initial" || t.state === "draining") return { type: "pending", text: sentence(t.state) };
  if (t.state === "unused") return { type: "stopped", text: "Unused" };
  return { type: "error", text: sentence(t.state) };
}

/**
 * The listener behind the load balancer's only port: the one with the lowest port number (measured on ALBs
 * with HTTP listeners and NLBs with TCP ones). Null when that wasn't measured, or when there is nothing to choose.
 */
export function answeringListener(lb: Pick<TLoadBalancer, "type">, listeners: TListener[]): TListener | null {
  const measured = lb.type === "application" ? "HTTP" : lb.type === "network" ? "TCP" : null;
  if (listeners.length === 0 || listeners.some((l) => l.protocol !== measured)) return null;
  return listeners.reduce((lowest, l) => (l.port < lowest.port ? l : lowest));
}

/** Editing replaces the default action, so it must be one that the form can show completely. The API refuses the rest. */
export function isEditable(l: TListener): boolean {
  const actions = l.rules.find((r) => r.priority === null)?.actions ?? [];
  return (l.protocol === "HTTP" || l.protocol === "TCP") && actions.length === 1 && ["forward", "redirect", "fixed-response"].includes(actions[0].type);
}
