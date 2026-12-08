import "server-only";

import {
  type Activity,
  type AutoScalingGroup,
  DescribeAutoScalingGroupsCommand,
  DescribeInstanceRefreshesCommand,
  DescribeLifecycleHooksCommand,
  DescribeScalingActivitiesCommand,
  DescribeWarmPoolCommand,
  type Instance,
  type InstanceRefresh,
  type LifecycleHook,
  paginateDescribeAutoScalingGroups,
  paginateDescribeScheduledActions,
  type ScheduledUpdateGroupAction,
} from "@aws-sdk/client-auto-scaling";
import { DescribeSubnetsCommand } from "@aws-sdk/client-ec2";

import type { TActivity, TGroup, TGroupDetails, TGroupInstance, THook, TRefresh, TScheduledAction, TTrigger, TWarmPool } from "@/features/autoscaling/types";
import { getClients } from "@/server/emulator/clients";
import { order } from "@/server/events/shared";
import { ApiError } from "@/server/http/api-error";

import { policiesOf } from "./policies";
import { autoscaling, iso } from "./shared";

const ACTIVITIES_MAX = 50;
const REFRESHES_MAX = 5;

const instanceOf = (i: Instance): TGroupInstance => ({
  id: i.InstanceId ?? "",
  zone: i.AvailabilityZone ?? "",
  lifecycle: i.LifecycleState ?? "",
  health: i.HealthStatus ?? "",
  type: i.InstanceType ?? null,
  templateVersion: i.LaunchTemplate?.Version ?? null,
  protectedFromScaleIn: i.ProtectedFromScaleIn === true,
});

export function groupOf(g: AutoScalingGroup): TGroup {
  const lt = g.LaunchTemplate ?? g.MixedInstancesPolicy?.LaunchTemplate?.LaunchTemplateSpecification;
  return {
    name: g.AutoScalingGroupName ?? "",
    arn: g.AutoScalingGroupARN ?? "",
    min: g.MinSize ?? 0,
    desired: g.DesiredCapacity ?? 0,
    max: g.MaxSize ?? 0,
    instances: (g.Instances ?? []).map(instanceOf).sort((a, b) => order(a.zone + a.id, b.zone + b.id)),
    healthCheckType: g.HealthCheckType ?? "EC2",
    healthCheckGrace: g.HealthCheckGracePeriod ?? 0,
    defaultCooldown: g.DefaultCooldown ?? 300,
    template: lt ? { id: lt.LaunchTemplateId ?? "", name: lt.LaunchTemplateName ?? "", version: lt.Version ?? "$Default" } : null,
    zones: [...(g.AvailabilityZones ?? [])].sort(),
    subnetIds: (g.VPCZoneIdentifier ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .sort(),
    targetGroupArns: [...(g.TargetGroupARNs ?? [])].sort(),
    suspended: (g.SuspendedProcesses ?? []).map((p) => p.ProcessName ?? "").filter(Boolean).sort(),
    metricsEnabled: (g.EnabledMetrics ?? []).length > 0,
    status: g.Status ?? null,
    createdAt: iso(g.CreatedTime),
    tags: (g.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "", propagate: t.PropagateAtLaunch === true })).sort((a, b) => order(a.key, b.key)),
  };
}

export function listGroups(): Promise<{ groups: TGroup[] }> {
  return autoscaling(async () => {
    const { autoscaling: client } = await getClients();
    const groups: TGroup[] = [];
    for await (const page of paginateDescribeAutoScalingGroups({ client }, {})) groups.push(...(page.AutoScalingGroups ?? []).map(groupOf));
    return { groups: groups.sort((a, b) => order(a.name, b.name)) };
  });
}

/** The raw group, or 404: DescribeAutoScalingGroups answers an unknown name with an empty list. */
export async function rawGroup(name: string): Promise<AutoScalingGroup> {
  const { autoscaling: client } = await getClients();
  const g = (await client.send(new DescribeAutoScalingGroupsCommand({ AutoScalingGroupNames: [name] }))).AutoScalingGroups?.[0];
  if (!g) throw new ApiError(404, "GROUP_NOT_FOUND", "The Auto Scaling group does not exist");
  return g;
}

const scheduledOf = (s: ScheduledUpdateGroupAction): TScheduledAction => ({
  name: s.ScheduledActionName ?? "",
  arn: s.ScheduledActionARN ?? "",
  startTime: iso(s.StartTime),
  endTime: iso(s.EndTime),
  recurrence: s.Recurrence ?? null,
  timeZone: s.TimeZone ?? null,
  min: s.MinSize ?? null,
  max: s.MaxSize ?? null,
  desired: s.DesiredCapacity ?? null,
});

const hookOf = (h: LifecycleHook): THook => ({
  name: h.LifecycleHookName ?? "",
  transition: h.LifecycleTransition ?? "",
  heartbeatTimeout: h.HeartbeatTimeout ?? 3600,
  globalTimeout: h.GlobalTimeout ?? 0,
  defaultResult: h.DefaultResult ?? "ABANDON",
  notificationTarget: h.NotificationTargetARN ?? null,
  roleArn: h.RoleARN ?? null,
});

const refreshOf = (r: InstanceRefresh): TRefresh => ({
  id: r.InstanceRefreshId ?? "",
  status: r.Status ?? "",
  percent: r.PercentageComplete ?? 0,
  toUpdate: r.InstancesToUpdate ?? 0,
  reason: r.StatusReason ?? null,
  startedAt: iso(r.StartTime),
  endedAt: iso(r.EndTime),
  minHealthy: r.Preferences?.MinHealthyPercentage ?? null,
  warmup: r.Preferences?.InstanceWarmup ?? null,
});

const int = (s: string | undefined) => (s === undefined ? null : Number(s));

/** What started an activity, from AWS's cause sentence. */
export function triggerOf(cause: string): TTrigger {
  const change = cause.match(/changing the desired capacity from (\d+) to (\d+)/);
  const base: TTrigger = { kind: "other", alarm: null, policy: null, schedule: null, from: int(change?.[1]), to: int(change?.[2]) };
  const alarm = cause.match(/a monitor alarm (.+?) in state \w+ triggered policy (.+?)(?: changing|\.\s|\.$)/);
  if (alarm) return { ...base, kind: "alarm", alarm: alarm[1], policy: alarm[2] };
  const policy = cause.match(/a user request executed policy (.+?)(?: changing|\.\s|\.$)/);
  if (policy) return { ...base, kind: "policy", policy: policy[1] };
  const schedule = cause.match(/a scheduled action (.+?) update of AutoScalingGroup/);
  if (schedule) return { ...base, kind: "schedule", schedule: schedule[1] };
  if (/a user request created an AutoScalingGroup/.test(cause)) return { ...base, kind: "create" };
  if (/instance refresh/i.test(cause)) return { ...base, kind: "refresh" };
  if (/standby/i.test(cause)) {
    // Moving in or out of standby can change the desired capacity: "was moved out of standby …, increasing the capacity from 3 to 4".
    const moved = cause.match(/was moved (?:out of|to) standby[^.]*?(?:increasing|shrinking) the capacity from (\d+) to (\d+)/);
    return { ...base, kind: "standby", from: base.from ?? int(moved?.[1]), to: base.to ?? int(moved?.[2]) };
  }
  if (/unhealthy|health-check|health check/i.test(cause)) return { ...base, kind: "health" };
  if (/a user request/.test(cause)) return { ...base, kind: "user" };
  return base;
}

const activityOf = (a: Activity): TActivity => ({
  id: a.ActivityId ?? "",
  status: a.StatusCode ?? "",
  description: a.Description ?? "",
  cause: (a.Cause ?? "").replace(/\s+/g, " ").trim(),
  message: a.StatusMessage ?? null,
  progress: a.Progress ?? null,
  startedAt: iso(a.StartTime),
  endedAt: iso(a.EndTime),
  trigger: triggerOf(a.Cause ?? ""),
});

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One activity's cause, as a short sentence. */
export function triggerText(t: TTrigger): string {
  const change = t.from !== null && t.to !== null ? ` (${t.from} → ${t.to})` : "";
  switch (t.kind) {
    case "alarm":
      return `alarm ${t.alarm} ran policy ${t.policy}${change}`;
    case "policy":
      return `a user ran policy ${t.policy}${change}`;
    case "schedule":
      return `scheduled action ${t.schedule} ran${change}`;
    case "create":
      return `the group was created${change}`;
    case "user":
      return `a user set the capacity${change}`;
    case "health":
      return "an unhealthy instance was replaced";
    case "standby":
      return `an instance moved to or from standby${change}`;
    case "refresh":
      return "an instance refresh replaced an instance";
    default:
      return "another cause";
  }
}

const PROCESS_TEXT: Record<string, string> = {
  Launch: "Launch is suspended: the group launches nothing, even below its desired capacity.",
  Terminate: "Terminate is suspended: the group terminates nothing, even above its desired capacity.",
  AlarmNotification: "AlarmNotification is suspended: alarms don't run the group's policies.",
  ScheduledActions: "ScheduledActions is suspended: scheduled actions don't run.",
  ReplaceUnhealthy: "ReplaceUnhealthy is suspended: unhealthy instances aren't replaced.",
  HealthCheck: "HealthCheck is suspended: the group doesn't check its instances' health.",
  AZRebalance: "AZRebalance is suspended: the group doesn't even out its zones.",
  AddToLoadBalancer: "AddToLoadBalancer is suspended: new instances aren't registered in the target groups.",
  InstanceRefresh: "InstanceRefresh is suspended: an instance refresh doesn't go on.",
};

const WAITING: Record<string, string> = { "Pending:Wait": "autoscaling:EC2_INSTANCE_LAUNCHING", "Terminating:Wait": "autoscaling:EC2_INSTANCE_TERMINATING" };

/** Why the group has its capacity, and what holds it. */
export function explainGroup(d: Omit<TGroupDetails, "explain">): string[] {
  const out: string[] = [];
  const bounds = `between the minimum ${d.min} and the maximum ${d.max}`;
  out.push(
    d.desired === d.max && d.max > d.min
      ? `Desired capacity ${d.desired}, at the maximum: no policy can add an instance until the maximum goes up.`
      : d.desired === d.min && d.max > d.min
        ? `Desired capacity ${d.desired}, at the minimum: no policy can remove an instance until the minimum goes down.`
        : `Desired capacity ${d.desired}, ${bounds}.`,
  );
  const inService = d.instances.filter((i) => i.lifecycle === "InService").length;
  const others = new Map<string, number>();
  for (const i of d.instances) if (i.lifecycle !== "InService") others.set(i.lifecycle, (others.get(i.lifecycle) ?? 0) + 1);
  const rest = [...others].sort(([a], [b]) => order(a, b)).map(([state, n]) => `${n} ${state}`);
  out.push(`${plural(inService, "instance")} in service${rest.length ? `; ${rest.join(", ")}` : ""}.`);
  for (const [state, transition] of Object.entries(WAITING)) {
    const n = others.get(state) ?? 0;
    if (!n) continue;
    const hooks = d.hooks.filter((h) => h.transition === transition);
    const names = hooks.map((h) => h.name).join(", ") || "a lifecycle hook";
    const timeout = hooks.length === 1 ? `, or ${hooks[0].defaultResult} applies after ${hooks[0].heartbeatTimeout} s` : "";
    out.push(`${plural(n, "instance waits", "instances wait")} for ${names}: complete the lifecycle action${timeout}.`);
  }
  if (d.instances.some((i) => i.health === "Unhealthy")) out.push("An unhealthy instance is being replaced: the group terminates it and launches another.");
  for (const p of d.suspended) out.push(PROCESS_TEXT[p] ?? `${p} is suspended.`);
  const refresh = d.refreshes.find((r) => ["Pending", "InProgress", "Cancelling", "Baking"].includes(r.status));
  if (refresh) out.push(`An instance refresh is replacing the instances: ${refresh.percent}% done, ${plural(refresh.toUpdate, "instance")} to go.`);
  const last = d.activities.find((a) => a.trigger.from !== null && a.trigger.to !== null && a.trigger.from !== a.trigger.to);
  if (last) out.push(`The last change of capacity: ${triggerText(last.trigger)}.`);
  if (!d.policies.length && !d.scheduled.length) out.push("Nothing changes the capacity on its own: the group has no scaling policy and no scheduled action.");
  return out;
}

/** The VPC of the group's subnets, or null when they are gone. */
async function vpcOf(subnetIds: string[]): Promise<string | null> {
  if (!subnetIds.length) return null;
  const { ec2 } = await getClients();
  try {
    return (await ec2.send(new DescribeSubnetsCommand({ SubnetIds: subnetIds }))).Subnets?.[0]?.VpcId ?? null;
  } catch (err) {
    if ((err as { name?: string }).name?.startsWith("InvalidSubnetID")) return null;
    throw err;
  }
}

export function getGroup(name: string): Promise<TGroupDetails> {
  return autoscaling(async () => {
    const { autoscaling: client } = await getClients();
    const g = await rawGroup(name);
    const group = groupOf(g);
    const scheduledP = (async () => {
      const out: TScheduledAction[] = [];
      for await (const page of paginateDescribeScheduledActions({ client }, { AutoScalingGroupName: name })) out.push(...(page.ScheduledUpdateGroupActions ?? []).map(scheduledOf));
      return out.sort((a, b) => order(a.name, b.name));
    })();
    const [vpcId, policies, scheduled, hooks, warm, refreshes, activities] = await Promise.all([
      vpcOf(group.subnetIds),
      policiesOf(group),
      scheduledP,
      client.send(new DescribeLifecycleHooksCommand({ AutoScalingGroupName: name })).then((r) => (r.LifecycleHooks ?? []).map(hookOf).sort((a, b) => order(a.name, b.name))),
      client.send(new DescribeWarmPoolCommand({ AutoScalingGroupName: name })),
      client.send(new DescribeInstanceRefreshesCommand({ AutoScalingGroupName: name, MaxRecords: REFRESHES_MAX })).then((r) => (r.InstanceRefreshes ?? []).map(refreshOf)),
      client.send(new DescribeScalingActivitiesCommand({ AutoScalingGroupName: name, MaxRecords: ACTIVITIES_MAX })).then((r) => (r.Activities ?? []).map(activityOf)),
    ]);
    const warmPool: TWarmPool | null = warm.WarmPoolConfiguration
      ? {
          state: warm.WarmPoolConfiguration.PoolState ?? "Stopped",
          min: warm.WarmPoolConfiguration.MinSize ?? 0,
          maxPrepared: warm.WarmPoolConfiguration.MaxGroupPreparedCapacity ?? null,
          instances: (warm.Instances ?? []).map(instanceOf).sort((a, b) => order(a.zone + a.id, b.zone + b.id)),
        }
      : null;
    const details = { ...group, vpcId, policies, scheduled, hooks, warmPool, refreshes, activities };
    return { ...details, explain: explainGroup(details) };
  });
}
