import "server-only";

import {
  AttachLoadBalancerTargetGroupsCommand,
  CancelInstanceRefreshCommand,
  CompleteLifecycleActionCommand,
  CreateAutoScalingGroupCommand,
  DeleteAutoScalingGroupCommand,
  DeleteLifecycleHookCommand,
  DeletePolicyCommand,
  DeleteScheduledActionCommand,
  DetachLoadBalancerTargetGroupsCommand,
  EnterStandbyCommand,
  ExecutePolicyCommand,
  ExitStandbyCommand,
  PutLifecycleHookCommand,
  PutScalingPolicyCommand,
  type PutScalingPolicyCommandInput,
  PutScheduledUpdateGroupActionCommand,
  ResumeProcessesCommand,
  SetDesiredCapacityCommand,
  SetInstanceHealthCommand,
  StartInstanceRefreshCommand,
  SuspendProcessesCommand,
  TerminateInstanceInAutoScalingGroupCommand,
  UpdateAutoScalingGroupCommand,
} from "@aws-sdk/client-auto-scaling";

import type {
  TCapacityBody,
  TCompleteHookBody,
  TExecutePolicyBody,
  TGroupBody,
  THealthBody,
  THookBody,
  TPolicyBody,
  TProcessesBody,
  TRefreshBody,
  TScheduledBody,
  TStandbyBody,
  TTerminateBody,
} from "@/features/autoscaling/schemas/autoscaling-schemas";
import { getClients } from "@/server/emulator/clients";

import { rawGroup } from "./groups";
import { autoscaling } from "./shared";

const client = async () => (await getClients()).autoscaling;

/** Create a group, or change one. Target groups are attached and detached to match. */
export function putGroup(b: TGroupBody): Promise<{ name: string }> {
  return autoscaling(async () => {
    const c = await client();
    const template = { LaunchTemplateId: b.templateId, Version: b.templateVersion };
    const subnets = b.subnetIds.join(",");
    if (b.create) {
      await c.send(
        new CreateAutoScalingGroupCommand({
          AutoScalingGroupName: b.name,
          LaunchTemplate: template,
          MinSize: b.min,
          MaxSize: b.max,
          DesiredCapacity: b.desired,
          VPCZoneIdentifier: subnets,
          HealthCheckType: b.healthCheckType,
          HealthCheckGracePeriod: b.healthCheckGrace,
          TargetGroupARNs: b.targetGroupArns.length ? b.targetGroupArns : undefined,
        }),
      );
      return { name: b.name };
    }
    const current = await rawGroup(b.name);
    await c.send(
      new UpdateAutoScalingGroupCommand({
        AutoScalingGroupName: b.name,
        LaunchTemplate: template,
        MinSize: b.min,
        MaxSize: b.max,
        DesiredCapacity: b.desired,
        VPCZoneIdentifier: subnets,
        HealthCheckType: b.healthCheckType,
        HealthCheckGracePeriod: b.healthCheckGrace,
      }),
    );
    const before = new Set(current.TargetGroupARNs ?? []);
    const after = new Set(b.targetGroupArns);
    const attach = [...after].filter((a) => !before.has(a));
    const detach = [...before].filter((a) => !after.has(a));
    if (attach.length) await c.send(new AttachLoadBalancerTargetGroupsCommand({ AutoScalingGroupName: b.name, TargetGroupARNs: attach }));
    if (detach.length) await c.send(new DetachLoadBalancerTargetGroupsCommand({ AutoScalingGroupName: b.name, TargetGroupARNs: detach }));
    return { name: b.name };
  });
}

export function deleteGroup(name: string, force: boolean): Promise<void> {
  return autoscaling(async () => {
    await (await client()).send(new DeleteAutoScalingGroupCommand({ AutoScalingGroupName: name, ForceDelete: force }));
  });
}

export function setCapacity(b: TCapacityBody): Promise<{ desired: number }> {
  return autoscaling(async () => {
    await (await client()).send(new SetDesiredCapacityCommand({ AutoScalingGroupName: b.name, DesiredCapacity: b.desired }));
    return { desired: b.desired };
  });
}

export function setProcesses(b: TProcessesBody): Promise<{ suspended: boolean }> {
  return autoscaling(async () => {
    const input = { AutoScalingGroupName: b.name, ScalingProcesses: b.processes };
    await (await client()).send(b.suspend ? new SuspendProcessesCommand(input) : new ResumeProcessesCommand(input));
    return { suspended: b.suspend };
  });
}

export function startRefresh(b: TRefreshBody): Promise<{ id: string }> {
  return autoscaling(async () => {
    const res = await (await client()).send(new StartInstanceRefreshCommand({ AutoScalingGroupName: b.name, Preferences: { MinHealthyPercentage: b.minHealthyPercentage, InstanceWarmup: b.warmup } }));
    return { id: res.InstanceRefreshId ?? "" };
  });
}

export function cancelRefresh(name: string): Promise<{ id: string }> {
  return autoscaling(async () => {
    const res = await (await client()).send(new CancelInstanceRefreshCommand({ AutoScalingGroupName: name }));
    return { id: res.InstanceRefreshId ?? "" };
  });
}

export function setHealth(b: THealthBody): Promise<{ instanceId: string }> {
  return autoscaling(async () => {
    await (await client()).send(new SetInstanceHealthCommand({ InstanceId: b.instanceId, HealthStatus: b.healthy ? "Healthy" : "Unhealthy" }));
    return { instanceId: b.instanceId };
  });
}

export function terminateInstance(b: TTerminateBody): Promise<{ instanceId: string }> {
  return autoscaling(async () => {
    await (await client()).send(new TerminateInstanceInAutoScalingGroupCommand({ InstanceId: b.instanceId, ShouldDecrementDesiredCapacity: b.decrement }));
    return { instanceId: b.instanceId };
  });
}

export function standby(b: TStandbyBody): Promise<{ instanceIds: string[] }> {
  return autoscaling(async () => {
    const c = await client();
    if (b.enter) await c.send(new EnterStandbyCommand({ AutoScalingGroupName: b.group, InstanceIds: b.instanceIds, ShouldDecrementDesiredCapacity: b.decrement }));
    else await c.send(new ExitStandbyCommand({ AutoScalingGroupName: b.group, InstanceIds: b.instanceIds }));
    return { instanceIds: b.instanceIds };
  });
}

export function executePolicy(b: TExecutePolicyBody): Promise<{ policy: string }> {
  return autoscaling(async () => {
    await (await client()).send(new ExecutePolicyCommand({ AutoScalingGroupName: b.group, PolicyName: b.policy, HonorCooldown: b.honorCooldown, MetricValue: b.metricValue, BreachThreshold: b.breachThreshold }));
    return { policy: b.policy };
  });
}

function policyInput(b: TPolicyBody): PutScalingPolicyCommandInput {
  const base = { AutoScalingGroupName: b.group, PolicyName: b.name, PolicyType: b.type };
  if (b.type === "TargetTrackingScaling")
    return {
      ...base,
      EstimatedInstanceWarmup: b.warmup,
      TargetTrackingConfiguration: {
        TargetValue: b.targetValue,
        DisableScaleIn: b.disableScaleIn,
        PredefinedMetricSpecification: b.predefined ? { PredefinedMetricType: b.predefined } : undefined,
        CustomizedMetricSpecification: b.custom ? { Namespace: b.custom.namespace, MetricName: b.custom.name, Statistic: b.custom.stat, Dimensions: b.custom.dimensions.map((d) => ({ Name: d.name, Value: d.value })) } : undefined,
      },
    };
  if (b.type === "StepScaling")
    return {
      ...base,
      AdjustmentType: b.adjustmentType,
      MinAdjustmentMagnitude: b.adjustmentType === "PercentChangeInCapacity" ? b.minAdjustmentMagnitude : undefined,
      EstimatedInstanceWarmup: b.warmup,
      StepAdjustments: b.steps.map((s) => ({ MetricIntervalLowerBound: s.lower ?? undefined, MetricIntervalUpperBound: s.upper ?? undefined, ScalingAdjustment: s.adjustment })),
    };
  return {
    ...base,
    AdjustmentType: b.adjustmentType,
    ScalingAdjustment: b.scalingAdjustment,
    MinAdjustmentMagnitude: b.adjustmentType === "PercentChangeInCapacity" ? b.minAdjustmentMagnitude : undefined,
    Cooldown: b.cooldown,
  };
}

export function putPolicy(b: TPolicyBody): Promise<{ name: string; arn: string }> {
  return autoscaling(async () => {
    await rawGroup(b.group);
    const res = await (await client()).send(new PutScalingPolicyCommand(policyInput(b)));
    return { name: b.name, arn: res.PolicyARN ?? "" };
  });
}

export function deletePolicy(group: string, name: string): Promise<void> {
  return autoscaling(async () => {
    await (await client()).send(new DeletePolicyCommand({ AutoScalingGroupName: group, PolicyName: name }));
  });
}

export function putScheduled(b: TScheduledBody): Promise<{ name: string }> {
  return autoscaling(async () => {
    await rawGroup(b.group);
    await (await client()).send(
      new PutScheduledUpdateGroupActionCommand({
        AutoScalingGroupName: b.group,
        ScheduledActionName: b.name,
        StartTime: b.startTime ? new Date(b.startTime) : undefined,
        EndTime: b.endTime ? new Date(b.endTime) : undefined,
        Recurrence: b.recurrence,
        TimeZone: b.timeZone,
        MinSize: b.min,
        MaxSize: b.max,
        DesiredCapacity: b.desired,
      }),
    );
    return { name: b.name };
  });
}

export function deleteScheduled(group: string, name: string): Promise<void> {
  return autoscaling(async () => {
    await (await client()).send(new DeleteScheduledActionCommand({ AutoScalingGroupName: group, ScheduledActionName: name }));
  });
}

export function putHook(b: THookBody): Promise<{ name: string }> {
  return autoscaling(async () => {
    await rawGroup(b.group);
    await (await client()).send(new PutLifecycleHookCommand({ AutoScalingGroupName: b.group, LifecycleHookName: b.name, LifecycleTransition: b.transition, HeartbeatTimeout: b.heartbeatTimeout, DefaultResult: b.defaultResult }));
    return { name: b.name };
  });
}

export function deleteHook(group: string, name: string): Promise<void> {
  return autoscaling(async () => {
    await (await client()).send(new DeleteLifecycleHookCommand({ AutoScalingGroupName: group, LifecycleHookName: name }));
  });
}

export function completeHook(b: TCompleteHookBody): Promise<{ instanceId: string }> {
  return autoscaling(async () => {
    await (await client()).send(new CompleteLifecycleActionCommand({ AutoScalingGroupName: b.group, LifecycleHookName: b.hook, InstanceId: b.instanceId, LifecycleActionResult: b.result }));
    return { instanceId: b.instanceId };
  });
}
