"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { useCompleteHook, useExecutePolicy, useSetCapacity, useSetProcesses, useStartRefresh, useTerminate } from "../hooks/use-autoscaling";
import { policySummary, POLICY_LABELS, PROCESS_HINTS } from "../lib/autoscaling";
import { issuesOf, numberOf, optionalNumber } from "../lib/form";
import { capacitySchema, executePolicySchema, PROCESSES, refreshSchema } from "../schemas/autoscaling-schemas";
import type { TGroup, TPolicy } from "../types";

const err = (message: string | undefined) => (message ? [{ message }] : []);

function Refused({ problem, title }: { problem: string | null; title: string }) {
  return problem ? (
    <ConsoleAlert type="error" title={title}>
      {problem}
    </ConsoleAlert>
  ) : null;
}

export function CapacityDialog({ group, onClose }: { group: TGroup; onClose: () => void }) {
  const set = useSetCapacity();
  const [desired, setDesired] = useState(String(group.desired));
  const [issue, setIssue] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const n = numberOf(desired);
  const outside = Number.isInteger(n) && (n < group.min || n > group.max);
  return (
    <FormDialog
      title="Set desired capacity"
      description={group.name}
      submitLabel="Set capacity"
      pending={set.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = capacitySchema.safeParse({ name: group.name, desired: n });
        if (!parsed.success) return setIssue(issuesOf(parsed.error).desired);
        if (outside) return setIssue(`Between the minimum ${group.min} and the maximum ${group.max}`);
        setIssue(undefined);
        set.mutate(parsed.data, {
          onSuccess: () => {
            toast.success(`${group.name}: desired capacity ${parsed.data.desired}`);
            onClose();
          },
          onError: (e2) => setProblem(errorMessage(e2, "Auto Scaling refused the capacity")),
        });
      }}
    >
      <Field data-invalid={Boolean(issue)}>
        <FieldLabel htmlFor="desired">Desired capacity</FieldLabel>
        <Input id="desired" inputMode="numeric" className="num" value={desired} aria-invalid={Boolean(issue)} onChange={(e) => setDesired(e.target.value)} />
        <FieldDescription>
          Between the minimum {group.min} and the maximum {group.max}. The group launches or terminates instances to match; a policy or a scheduled action may change it again.
        </FieldDescription>
        <FieldError errors={err(issue)} />
      </Field>
      <Refused problem={problem} title="Auto Scaling refused the capacity" />
    </FormDialog>
  );
}

export function ProcessesDialog({ group, onClose }: { group: TGroup; onClose: () => void }) {
  const set = useSetProcesses();
  const [suspended, setSuspended] = useState<string[]>(group.suspended);
  const [problem, setProblem] = useState<string | null>(null);
  const toSuspend = suspended.filter((p) => !group.suspended.includes(p));
  const toResume = group.suspended.filter((p) => !suspended.includes(p));
  return (
    <FormDialog
      title="Suspend or resume processes"
      description={group.name}
      submitLabel="Save"
      pending={set.isPending}
      blocked={!toSuspend.length && !toResume.length}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        setProblem(null);
        try {
          if (toSuspend.length) await set.mutateAsync({ name: group.name, processes: toSuspend as (typeof PROCESSES)[number][], suspend: true });
          if (toResume.length) await set.mutateAsync({ name: group.name, processes: toResume as (typeof PROCESSES)[number][], suspend: false });
          toast.success(`${group.name}: processes saved`);
          onClose();
        } catch (e2) {
          setProblem(errorMessage(e2, "Auto Scaling refused the change"));
        }
      }}
    >
      <p>A suspended process stops until you resume it. Suspend Launch, raise the desired capacity, and nothing starts until Launch is resumed.</p>
      <ul aria-label="Processes" className="flex flex-col gap-2">
        {PROCESSES.map((p) => (
          <li key={p}>
            <label className="flex cursor-pointer items-start gap-2">
              <Checkbox className="mt-0.5" checked={suspended.includes(p)} onCheckedChange={(on) => setSuspended(on ? [...suspended, p] : suspended.filter((x) => x !== p))} />
              <span>
                <span className="block font-bold">Suspend {p}</span>
                <span className="text-xs text-counter">{PROCESS_HINTS[p]}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Refused problem={problem} title="Auto Scaling refused the change" />
    </FormDialog>
  );
}

export function RefreshDialog({ group, onClose }: { group: TGroup; onClose: () => void }) {
  const start = useStartRefresh();
  const [minHealthy, setMinHealthy] = useState("90");
  const [warmup, setWarmup] = useState("");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      title="Start instance refresh"
      description={group.name}
      submitLabel="Start refresh"
      pending={start.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = refreshSchema.safeParse({ name: group.name, minHealthyPercentage: numberOf(minHealthy), warmup: optionalNumber(warmup) });
        if (!parsed.success) return setIssues(issuesOf(parsed.error));
        setIssues({});
        start.mutate(parsed.data, {
          onSuccess: () => {
            toast.success(`${group.name}: instance refresh started`);
            onClose();
          },
          onError: (e2) => setProblem(errorMessage(e2, "Auto Scaling refused the refresh")),
        });
      }}
    >
      <p>
        The group replaces its instances a few at a time with ones from the launch template ({group.template ? `${group.template.name}, ${group.template.version}` : "none"}), keeping a share of them in service.
      </p>
      <Field data-invalid={Boolean(issues.minHealthyPercentage)}>
        <FieldLabel htmlFor="min-healthy">Minimum healthy (%)</FieldLabel>
        <Input id="min-healthy" inputMode="numeric" className="num" value={minHealthy} aria-invalid={Boolean(issues.minHealthyPercentage)} onChange={(e) => setMinHealthy(e.target.value)} />
        <FieldDescription>The share of the desired capacity that stays in service. Lower replaces more at once.</FieldDescription>
        <FieldError errors={err(issues.minHealthyPercentage)} />
      </Field>
      <Field data-invalid={Boolean(issues.warmup)}>
        <FieldLabel htmlFor="warmup">Instance warm-up (seconds, optional)</FieldLabel>
        <Input id="warmup" inputMode="numeric" className="num" value={warmup} aria-invalid={Boolean(issues.warmup)} onChange={(e) => setWarmup(e.target.value)} />
        <FieldDescription>How long a new instance takes before the next ones are replaced.</FieldDescription>
        <FieldError errors={err(issues.warmup)} />
      </Field>
      <Refused problem={problem} title="Auto Scaling refused the refresh" />
    </FormDialog>
  );
}

export function RunPolicyDialog({ group, policy, onClose }: { group: TGroup; policy: TPolicy; onClose: () => void }) {
  const run = useExecutePolicy();
  const step = policy.type === "StepScaling";
  const threshold = policy.alarms.find((a) => a.threshold !== null)?.threshold ?? null;
  const [honor, setHonor] = useState<"no" | "yes">("no");
  const [metricValue, setMetricValue] = useState("");
  const [breach, setBreach] = useState(threshold === null ? "" : String(threshold));
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      title={`Run ${policy.name}`}
      description={`${POLICY_LABELS[policy.type] ?? policy.type}: ${policySummary(policy)}`}
      submitLabel="Run policy"
      pending={run.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = executePolicySchema.safeParse({
          group: group.name,
          policy: policy.name,
          honorCooldown: honor === "yes",
          metricValue: step ? numberOf(metricValue) : undefined,
          breachThreshold: step ? numberOf(breach) : undefined,
        });
        if (!parsed.success) return setIssues(issuesOf(parsed.error));
        setIssues({});
        setProblem(null);
        run.mutate(parsed.data, {
          onSuccess: () => {
            toast.success(`${policy.name} ran`);
            onClose();
          },
          onError: (e2) => setProblem(errorMessage(e2, "Auto Scaling refused to run the policy")),
        });
      }}
    >
      <p>The group changes as if an alarm had run the policy. The activity history then says a user ran it.</p>
      {step ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={Boolean(issues.metricValue)}>
            <FieldLabel htmlFor="metric-value">Metric value</FieldLabel>
            <Input id="metric-value" inputMode="decimal" className="num" value={metricValue} aria-invalid={Boolean(issues.metricValue)} onChange={(e) => setMetricValue(e.target.value)} />
            <FieldDescription>The value the alarm would have seen.</FieldDescription>
            <FieldError errors={err(issues.metricValue)} />
          </Field>
          <Field data-invalid={Boolean(issues.breachThreshold)}>
            <FieldLabel htmlFor="breach">Threshold</FieldLabel>
            <Input id="breach" inputMode="decimal" className="num" value={breach} aria-invalid={Boolean(issues.breachThreshold)} onChange={(e) => setBreach(e.target.value)} />
            <FieldDescription>{threshold === null ? "The alarm's threshold." : "From the policy's alarm."}</FieldDescription>
            <FieldError errors={err(issues.breachThreshold)} />
          </Field>
        </div>
      ) : null}
      {step ? <p className="text-counter">The step is the one whose range holds the value minus the threshold. A value no step covers is refused.</p> : null}
      <Field>
        <FieldLabel>Cooldown</FieldLabel>
        <RadioRow
          label="Cooldown"
          value={honor}
          onChange={setHonor}
          options={[
            { value: "no", label: "Run now", hint: "Even during a cooldown" },
            { value: "yes", label: "Honour the cooldown", hint: "Refused while one runs" },
          ]}
        />
      </Field>
      <Refused problem={problem} title="Auto Scaling refused to run the policy" />
    </FormDialog>
  );
}

export function TerminateDialog({ group, instanceId, onClose }: { group: TGroup; instanceId: string; onClose: () => void }) {
  const terminate = useTerminate();
  const [decrement, setDecrement] = useState<"no" | "yes">("no");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      title={`Terminate ${instanceId}?`}
      description={group.name}
      submitLabel="Terminate"
      pending={terminate.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(null);
        terminate.mutate(
          { instanceId, decrement: decrement === "yes" },
          {
            onSuccess: () => {
              toast.success(`${instanceId} is terminating`);
              onClose();
            },
            onError: (e2) => setProblem(errorMessage(e2, "Auto Scaling refused to terminate the instance")),
          },
        );
      }}
    >
      <RadioRow
        label="Desired capacity"
        value={decrement}
        onChange={setDecrement}
        options={[
          { value: "no", label: "Replace it", hint: `Desired stays ${group.desired}: the group launches another` },
          { value: "yes", label: "Shrink the group", hint: `Desired goes to ${Math.max(group.desired - 1, 0)}` },
        ]}
      />
      {decrement === "yes" && group.desired <= group.min ? <ConsoleAlert type="warning">The group is at its minimum ({group.min}): Auto Scaling refuses to shrink it below.</ConsoleAlert> : null}
      <Refused problem={problem} title="Auto Scaling refused to terminate the instance" />
    </FormDialog>
  );
}

export function CompleteHookDialog({ group, instanceId, hooks, onClose }: { group: TGroup; instanceId: string; hooks: string[]; onClose: () => void }) {
  const complete = useCompleteHook();
  const [hook, setHook] = useState(hooks[0] ?? "");
  const [result, setResult] = useState<"CONTINUE" | "ABANDON">("CONTINUE");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      title="Complete lifecycle action"
      description={instanceId}
      submitLabel="Complete"
      pending={complete.isPending}
      blocked={!hook}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(null);
        complete.mutate(
          { group: group.name, hook, instanceId, result },
          {
            onSuccess: () => {
              toast.success(`${instanceId}: ${result === "CONTINUE" ? "continues" : "abandoned"}`);
              onClose();
            },
            onError: (e2) => setProblem(errorMessage(e2, "Auto Scaling refused to complete the action")),
          },
        );
      }}
    >
      <p>Your code would do this after it prepares the instance (or saves its data, when it terminates).</p>
      {hooks.length > 1 ? (
        <Field>
          <FieldLabel>Hook</FieldLabel>
          <RadioRow label="Hook" value={hook} onChange={setHook} options={hooks.map((h) => ({ value: h, label: h }))} />
        </Field>
      ) : null}
      <Field>
        <FieldLabel>Result</FieldLabel>
        <RadioRow
          label="Result"
          value={result}
          onChange={setResult}
          options={[
            { value: "CONTINUE", label: "Continue", hint: "Launching: into service. Terminating: terminate it" },
            { value: "ABANDON", label: "Abandon", hint: "Launching: terminate it. Terminating: terminate it" },
          ]}
        />
      </Field>
      <Refused problem={problem} title="Auto Scaling refused to complete the action" />
    </FormDialog>
  );
}
