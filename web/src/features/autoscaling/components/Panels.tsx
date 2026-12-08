"use client";

import { type ReactNode, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { alarmHref, stateText, stateType } from "@/features/cloudwatch/lib/cloudwatch";
import { errorMessage } from "@/lib/form-errors";

import { useCancelRefresh, useDeleteHook, useDeletePolicy, useDeleteScheduled, useSetHealth, useStandby } from "../hooks/use-autoscaling";
import { ACTIVITY_LABELS, activityType, policySummary, POLICY_LABELS, refreshType, TRANSITION_LABELS } from "../lib/autoscaling";
import type { TActivity, TGroupDetails, TGroupInstance, THook, TPolicy, TRefresh, TScheduledAction } from "../types";
import { CompleteHookDialog, RunPolicyDialog, TerminateDialog } from "./ActionDialogs";
import { HookDialog, PolicyDialog, ScheduledDialog } from "./ConfigDialogs";
import { Health, InstanceLink, Lifecycle, linkClass, none, stamp } from "./parts";

const WAIT_TRANSITION: Record<string, string> = { "Pending:Wait": "autoscaling:EC2_INSTANCE_LAUNCHING", "Terminating:Wait": "autoscaling:EC2_INSTANCE_TERMINATING" };

export function WhyPanel({ g }: { g: TGroupDetails }) {
  return (
    <ConsoleContainer title={`Why it has ${g.desired} instance${g.desired === 1 ? "" : "s"}`} description="The desired capacity, what holds it, and the last change.">
      <div className="flex flex-col gap-4">
        <dl className="flex flex-wrap gap-x-10 gap-y-2">
          {(
            [
              ["Minimum", g.min],
              ["Desired", g.desired],
              ["Maximum", g.max],
              ["In service", g.instances.filter((i) => i.lifecycle === "InService").length],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="flex flex-col">
              <dt className="text-xs text-counter">{label}</dt>
              <dd className="num text-2xl font-bold">{n}</dd>
            </div>
          ))}
        </dl>
        <ul aria-label="Why" className="flex max-w-4xl list-disc flex-col gap-1 pl-5 text-pretty">
          {g.explain.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      </div>
    </ConsoleContainer>
  );
}

type TInstanceDialog = { kind: "terminate" | "hook"; id: string } | null;

export function InstancesPanel({ g }: { g: TGroupDetails }) {
  const health = useSetHealth();
  const standby = useStandby();
  const [dialog, setDialog] = useState<TInstanceDialog>(null);
  const busy = health.isPending || standby.isPending;
  const markHealth = (i: TGroupInstance) =>
    health.mutate(
      { instanceId: i.id, healthy: i.health !== "Healthy" },
      {
        onSuccess: () => toast.success(i.health === "Healthy" ? `${i.id} marked unhealthy: the group replaces it` : `${i.id} marked healthy`),
        onError: (e) => toast.error(errorMessage(e, "Auto Scaling refused the health change")),
      },
    );
  const toggleStandby = (i: TGroupInstance) =>
    standby.mutate(
      { group: g.name, instanceIds: [i.id], enter: i.lifecycle === "InService", decrement: false },
      {
        onSuccess: () => toast.success(i.lifecycle === "InService" ? `${i.id} moved to standby: the group launches another` : `${i.id} back in service: the desired capacity goes up by one`),
        onError: (e) => toast.error(errorMessage(e, "Auto Scaling refused the standby change")),
      },
    );
  const waiting = (i: TGroupInstance) => g.hooks.filter((h) => h.transition === WAIT_TRANSITION[i.lifecycle]).map((h) => h.name);
  return (
    <ConsoleContainer title="Instances" counter={`(${g.instances.length})`} description="Each instance's place in its lifecycle. Mark one unhealthy or terminate it to watch the group replace it.">
      <SimpleTable<TGroupInstance>
        rows={g.instances}
        keyOf={(i) => i.id}
        empty="No instances: the desired capacity is 0, or Launch is suspended."
        columns={[
          { header: "Instance", cell: (i) => <InstanceLink id={i.id} /> },
          { header: "Lifecycle", cell: (i) => <Lifecycle state={i.lifecycle} /> },
          { header: "Health", cell: (i) => <Health health={i.health} /> },
          { header: "Zone", cell: (i) => i.zone },
          { header: "Type", cell: (i) => i.type ?? none },
          { header: "Template version", cell: (i) => i.templateVersion ?? none },
          {
            header: "Actions",
            cell: (i) => (
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                {WAIT_TRANSITION[i.lifecycle] && waiting(i).length ? (
                  <RowAction label={`Complete lifecycle action for ${i.id}`} onClick={() => setDialog({ kind: "hook", id: i.id })}>
                    Complete hook
                  </RowAction>
                ) : null}
                {i.lifecycle === "InService" || i.lifecycle === "Standby" ? (
                  <RowAction label={`${i.lifecycle === "InService" ? "Move to standby" : "Return to service"} ${i.id}`} disabled={busy} onClick={() => toggleStandby(i)}>
                    {i.lifecycle === "InService" ? "Standby" : "Return to service"}
                  </RowAction>
                ) : null}
                {i.lifecycle === "InService" ? (
                  <RowAction label={`Mark ${i.id} ${i.health === "Healthy" ? "unhealthy" : "healthy"}`} disabled={busy} onClick={() => markHealth(i)}>
                    {i.health === "Healthy" ? "Mark unhealthy" : "Mark healthy"}
                  </RowAction>
                ) : null}
                {i.lifecycle === "InService" || i.lifecycle === "Standby" ? (
                  <RowAction label={`Terminate ${i.id}`} onClick={() => setDialog({ kind: "terminate", id: i.id })}>
                    Terminate
                  </RowAction>
                ) : null}
              </span>
            ),
          },
        ]}
      />
      {dialog?.kind === "terminate" ? <TerminateDialog group={g} instanceId={dialog.id} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "hook" ? (
        <CompleteHookDialog group={g} instanceId={dialog.id} hooks={waiting(g.instances.find((i) => i.id === dialog.id) ?? g.instances[0])} onClose={() => setDialog(null)} />
      ) : null}
    </ConsoleContainer>
  );
}

function PolicyItem({ p, onRun, onDelete }: { p: TPolicy; onRun: () => void; onDelete: () => void }) {
  return (
    <li className="flex flex-col gap-3 border-t border-border py-4 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h3 className="font-bold break-all">{p.name}</h3>
          <span className="text-counter">
            {POLICY_LABELS[p.type] ?? p.type}: <span className="num">{policySummary(p)}</span>
          </span>
        </div>
        <div className="flex gap-2">
          <ConsoleButton onClick={onDelete}>Delete</ConsoleButton>
          {p.type === "StepScaling" || p.type === "SimpleScaling" ? <ConsoleButton onClick={onRun}>Run</ConsoleButton> : null}
        </div>
      </div>
      {p.alarms.length ? (
        <SimpleTable<TPolicy["alarms"][number]>
          rows={p.alarms}
          keyOf={(a) => a.name}
          empty=""
          columns={[
            {
              header: "Alarm",
              cell: (a) => (
                <Link href={alarmHref(a.name)} className={`${linkClass} break-all`}>
                  {a.name}
                </Link>
              ),
            },
            { header: "State", cell: (a) => <StatusIndicator type={stateType(a.state)}>{stateText(a.state)}</StatusIndicator> },
            { header: "Runs it when", cell: (a) => stateText(a.on) },
            { header: "Condition", cell: (a) => <span className="break-words">{a.condition}</span> },
            { header: "Data", cell: (a) => (a.hasData === null ? <span className="text-counter">Metric math</span> : a.hasData ? "Yes" : <StatusIndicator type="warning">None</StatusIndicator>) },
          ]}
        />
      ) : null}
      {p.explain.length ? (
        <ul aria-label={`What makes ${p.name} act`} className="flex max-w-4xl list-disc flex-col gap-1 pl-5 text-pretty">
          {p.explain.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function PoliciesPanel({ g }: { g: TGroupDetails }) {
  const remove = useDeletePolicy();
  const [creating, setCreating] = useState(false);
  const [running, setRunning] = useState<TPolicy | null>(null);
  const [deleting, setDeleting] = useState<TPolicy | null>(null);
  return (
    <ConsoleContainer
      title="What will scale it"
      counter={`(${g.policies.length})`}
      description="Each scaling policy, the alarms that run it, and what the emulator does differently from AWS."
      actions={<ConsoleButton onClick={() => setCreating(true)}>Create policy</ConsoleButton>}
    >
      {g.policies.length ? (
        <ul className="flex flex-col">
          {g.policies.map((p) => (
            <PolicyItem key={p.arn || p.name} p={p} onRun={() => setRunning(p)} onDelete={() => setDeleting(p)} />
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-muted-foreground">No scaling policies: only you and scheduled actions change the capacity.</p>
      )}
      {creating ? <PolicyDialog group={g} onClose={() => setCreating(false)} /> : null}
      {running ? <RunPolicyDialog group={g} policy={running} onClose={() => setRunning(null)} /> : null}
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete policy ${deleting?.name ?? ""}?`}
        description={deleting?.type === "TargetTrackingScaling" ? "Its two alarms are deleted with it." : "Alarms that name it stay, and their action then fails."}
        confirmText={deleting?.name ?? ""}
        pending={remove.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(
            { group: g.name, name: deleting.name },
            {
              onSuccess: () => {
                toast.success(`Policy ${deleting.name} deleted`);
                setDeleting(null);
              },
              onError: (e) => toast.error(errorMessage(e, "Auto Scaling refused to delete the policy")),
            },
          )
        }
      />
    </ConsoleContainer>
  );
}

const capacityText = (s: { min: number | null; desired: number | null; max: number | null }) =>
  [s.min !== null ? `min ${s.min}` : null, s.desired !== null ? `desired ${s.desired}` : null, s.max !== null ? `max ${s.max}` : null].filter(Boolean).join(", ");

/** A small table with a delete action per row, behind a typed confirmation. */
function DeletableTable<TRow extends { name: string }>({
  rows,
  noun,
  empty,
  warning,
  columns,
  pending,
  onDelete,
}: {
  rows: TRow[];
  noun: string;
  empty: string;
  /** What deleting it changes. */
  warning: string;
  columns: { header: string; cell: (row: TRow) => ReactNode }[];
  pending: boolean;
  onDelete: (row: TRow, done: () => void) => void;
}) {
  const [deleting, setDeleting] = useState<TRow | null>(null);
  return (
    <>
      <SimpleTable<TRow>
        rows={rows}
        keyOf={(r) => r.name}
        empty={empty}
        columns={[
          ...columns,
          {
            header: "Actions",
            cell: (r) => (
              <RowAction label={`Delete ${noun} ${r.name}`} onClick={() => setDeleting(r)}>
                Delete
              </RowAction>
            ),
          },
        ]}
      />
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete ${noun} ${deleting?.name ?? ""}?`}
        description={warning}
        confirmText={deleting?.name ?? ""}
        pending={pending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={() => deleting && onDelete(deleting, () => setDeleting(null))}
      />
    </>
  );
}

export function ScheduledPanel({ g }: { g: TGroupDetails }) {
  const remove = useDeleteScheduled();
  const [creating, setCreating] = useState(false);
  return (
    <ConsoleContainer
      title="Scheduled actions"
      counter={`(${g.scheduled.length})`}
      description="Capacity changes at set times. A one-off action is deleted after it runs."
      actions={<ConsoleButton onClick={() => setCreating(true)}>Create scheduled action</ConsoleButton>}
    >
      <DeletableTable<TScheduledAction>
        rows={g.scheduled}
        noun="scheduled action"
        empty="No scheduled actions."
        warning="It won't run again. The group keeps its current capacity."
        pending={remove.isPending}
        onDelete={(s, done) =>
          remove.mutate(
            { group: g.name, name: s.name },
            {
              onSuccess: () => {
                toast.success(`Scheduled action ${s.name} deleted`);
                done();
              },
              onError: (e) => toast.error(errorMessage(e, "Auto Scaling refused to delete the action")),
            },
          )
        }
        columns={[
          { header: "Name", cell: (s) => <span className="break-all">{s.name}</span> },
          { header: "Next run", cell: (s) => stamp(s.startTime) },
          { header: "Recurrence", cell: (s) => (s.recurrence ? <span className="font-mono text-[13px]">{`${s.recurrence}${s.timeZone ? ` (${s.timeZone})` : " (UTC)"}`}</span> : "Once") },
          { header: "Sets", cell: (s) => capacityText(s) || none },
        ]}
      />
      {creating ? <ScheduledDialog group={g} onClose={() => setCreating(false)} /> : null}
    </ConsoleContainer>
  );
}

export function HooksPanel({ g }: { g: TGroupDetails }) {
  const remove = useDeleteHook();
  const [creating, setCreating] = useState(false);
  return (
    <ConsoleContainer
      title="Lifecycle hooks"
      counter={`(${g.hooks.length})`}
      description="A hook holds an instance while it launches or terminates, until your code completes the action or the timeout ends."
      actions={<ConsoleButton onClick={() => setCreating(true)}>Create hook</ConsoleButton>}
    >
      <DeletableTable<THook>
        rows={g.hooks}
        noun="hook"
        empty="No lifecycle hooks."
        warning="Instances no longer wait for it when they launch or terminate."
        pending={remove.isPending}
        onDelete={(h, done) =>
          remove.mutate(
            { group: g.name, name: h.name },
            {
              onSuccess: () => {
                toast.success(`Hook ${h.name} deleted`);
                done();
              },
              onError: (e) => toast.error(errorMessage(e, "Auto Scaling refused to delete the hook")),
            },
          )
        }
        columns={[
          { header: "Name", cell: (h) => <span className="break-all">{h.name}</span> },
          { header: "When", cell: (h) => TRANSITION_LABELS[h.transition] ?? h.transition },
          { header: "Heartbeat timeout", cell: (h) => <span className="num">{h.heartbeatTimeout} s</span> },
          { header: "Default result", cell: (h) => (h.defaultResult === "CONTINUE" ? "Continue" : "Abandon") },
          { header: "Notifies", cell: (h) => (h.notificationTarget ? <span className="break-all">{h.notificationTarget.split(":").at(-1)}</span> : none) },
        ]}
      />
      {creating ? <HookDialog group={g} onClose={() => setCreating(false)} /> : null}
    </ConsoleContainer>
  );
}

export function RefreshPanel({ g, onStart }: { g: TGroupDetails; onStart: () => void }) {
  const cancel = useCancelRefresh();
  const active = g.refreshes.some((r) => ["Pending", "InProgress", "Baking"].includes(r.status));
  return (
    <ConsoleContainer
      title="Instance refreshes"
      counter={`(${g.refreshes.length})`}
      description="Replacing every instance with one from the launch template, a few at a time. The last five."
      actions={
        active ? (
          <ConsoleButton
            disabled={cancel.isPending}
            onClick={() =>
              cancel.mutate(g.name, {
                onSuccess: () => toast.success("Instance refresh cancelled"),
                onError: (e) => toast.error(errorMessage(e, "Auto Scaling refused to cancel the refresh")),
              })
            }
          >
            Cancel refresh
          </ConsoleButton>
        ) : (
          <ConsoleButton onClick={onStart}>Start instance refresh</ConsoleButton>
        )
      }
    >
      <SimpleTable<TRefresh>
        rows={g.refreshes}
        keyOf={(r) => r.id}
        empty="No instance refresh yet."
        columns={[
          { header: "Status", cell: (r) => <StatusIndicator type={refreshType(r.status)}>{r.status}</StatusIndicator> },
          { header: "Done", numeric: true, cell: (r) => `${r.percent}%` },
          { header: "To replace", numeric: true, cell: (r) => r.toUpdate },
          { header: "Minimum healthy", numeric: true, cell: (r) => (r.minHealthy === null ? none : `${r.minHealthy}%`) },
          { header: "Started", cell: (r) => stamp(r.startedAt) },
          { header: "Ended", cell: (r) => stamp(r.endedAt) },
        ]}
      />
    </ConsoleContainer>
  );
}

export function WarmPoolPanel({ g }: { g: TGroupDetails }) {
  if (!g.warmPool) return null;
  const w = g.warmPool;
  return (
    <ConsoleContainer title="Warm pool" counter={`(${w.instances.length})`} description={`Instances kept ${w.state.toLowerCase()} and ready, so a scale-out starts faster. Minimum ${w.min}.`}>
      <SimpleTable<TGroupInstance>
        rows={w.instances}
        keyOf={(i) => i.id}
        empty="No warmed instances."
        columns={[
          { header: "Instance", cell: (i) => <InstanceLink id={i.id} /> },
          { header: "Lifecycle", cell: (i) => <Lifecycle state={i.lifecycle} /> },
          { header: "Zone", cell: (i) => i.zone },
        ]}
      />
    </ConsoleContainer>
  );
}

export function ActivityPanel({ g }: { g: TGroupDetails }) {
  return (
    <ConsoleContainer title="Activity" counter={`(${g.activities.length})`} description="Every launch and termination, newest first, with what caused it. The last 50.">
      <SimpleTable<TActivity>
        rows={g.activities}
        keyOf={(a) => a.id}
        empty="No activity yet."
        columns={[
          { header: "Status", cell: (a) => <StatusIndicator type={activityType(a.status)}>{ACTIVITY_LABELS[a.status] ?? a.status}</StatusIndicator> },
          { header: "Started", cell: (a) => stamp(a.startedAt) },
          { header: "What", cell: (a) => <span className="break-words">{a.description}</span> },
          {
            header: "Cause",
            cell: (a) => (
              <span className="flex flex-col gap-1">
                {a.trigger.kind === "alarm" && a.trigger.alarm ? (
                  <span>
                    Alarm{" "}
                    <Link href={alarmHref(a.trigger.alarm)} className={`${linkClass} break-all`}>
                      {a.trigger.alarm}
                    </Link>{" "}
                    ran {a.trigger.policy}
                  </span>
                ) : null}
                <span className="text-xs break-words text-counter">{a.cause}</span>
              </span>
            ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}
