"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorField, errorMessage } from "@/lib/form-errors";

import { usePutHook, usePutPolicy, usePutScheduled } from "../hooks/use-autoscaling";
import { ADJUSTMENT_LABELS, PREDEFINED_LABELS } from "../lib/autoscaling";
import { issuesOf, numberOf, optionalNumber } from "../lib/form";
import { ADJUSTMENT_TYPES, hookSchema, policySchema, PREDEFINED, scheduledSchema, STATS } from "../schemas/autoscaling-schemas";
import type { TGroup } from "../types";

const err = (message: string | undefined) => (message ? [{ message }] : []);

function Refused({ problem, title }: { problem: string | null; title: string }) {
  return problem ? (
    <ConsoleAlert type="error" title={title}>
      {problem}
    </ConsoleAlert>
  ) : null;
}

function TextField({ id, label, value, onChange, issue, hint, numeric }: { id: string; label: string; value: string; onChange: (v: string) => void; issue?: string; hint?: string; numeric?: boolean }) {
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} autoComplete="off" inputMode={numeric ? "decimal" : undefined} className={numeric ? "num" : undefined} value={value} aria-invalid={Boolean(issue)} onChange={(e) => onChange(e.target.value)} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      <FieldError errors={err(issue)} />
    </Field>
  );
}

type TKind = "TargetTrackingScaling" | "StepScaling" | "SimpleScaling";
type TStepRow = { lower: string; upper: string; adjustment: string };
type TAdjustment = (typeof ADJUSTMENT_TYPES)[number];

/** "Name=Value" per line → dimensions; a line without "=" stays a problem for the schema. */
const dimensionsOf = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf("=");
      return i < 0 ? { name: l, value: "" } : { name: l.slice(0, i), value: l.slice(i + 1) };
    });

const bound = (text: string) => (text.trim() === "" ? null : Number(text));

export function PolicyDialog({ group, onClose }: { group: TGroup; onClose: () => void }) {
  const save = usePutPolicy();
  const [kind, setKind] = useState<TKind>("TargetTrackingScaling");
  const [name, setName] = useState("");
  const [source, setSource] = useState<"predefined" | "custom">("custom");
  const [predefined, setPredefined] = useState<(typeof PREDEFINED)[number]>("ASGAverageCPUUtilization");
  const [namespace, setNamespace] = useState("");
  const [metric, setMetric] = useState("");
  const [stat, setStat] = useState<(typeof STATS)[number]>("Average");
  const [dims, setDims] = useState("");
  const [target, setTarget] = useState("");
  const [noScaleIn, setNoScaleIn] = useState(false);
  const [warmup, setWarmup] = useState("");
  const [adjustmentType, setAdjustmentType] = useState<TAdjustment>("ChangeInCapacity");
  const [steps, setSteps] = useState<TStepRow[]>([{ lower: "0", upper: "", adjustment: "1" }]);
  const [adjustment, setAdjustment] = useState("1");
  const [cooldown, setCooldown] = useState("");
  const [magnitude, setMagnitude] = useState("");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);

  const body = () => {
    const base = { group: group.name, name };
    const minAdjustmentMagnitude = adjustmentType === "PercentChangeInCapacity" ? optionalNumber(magnitude) : undefined;
    if (kind === "TargetTrackingScaling")
      return {
        ...base,
        type: kind,
        targetValue: numberOf(target),
        predefined: source === "predefined" ? predefined : null,
        custom: source === "custom" ? { namespace, name: metric, stat, dimensions: dimensionsOf(dims) } : null,
        disableScaleIn: noScaleIn,
        warmup: optionalNumber(warmup),
      };
    if (kind === "StepScaling")
      return { ...base, type: kind, adjustmentType, minAdjustmentMagnitude, warmup: optionalNumber(warmup), steps: steps.map((s) => ({ lower: bound(s.lower), upper: bound(s.upper), adjustment: numberOf(s.adjustment) })) };
    return { ...base, type: kind, adjustmentType, minAdjustmentMagnitude, scalingAdjustment: numberOf(adjustment), cooldown: optionalNumber(cooldown) };
  };

  /** Steps follow each other: a new upper bound moves the next step's lower bound while they still match. */
  const setStep = (i: number, patch: Partial<TStepRow>) =>
    setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : j === i + 1 && patch.upper !== undefined && s.lower === steps[i].upper ? { ...s, lower: patch.upper } : s)));

  return (
    <FormDialog
      title="Create scaling policy"
      description={group.name}
      submitLabel="Create policy"
      pending={save.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = policySchema.safeParse(body());
        if (!parsed.success) return setIssues(issuesOf(parsed.error));
        setIssues({});
        setProblem(null);
        save.mutate(parsed.data, {
          onSuccess: ({ name: saved }) => {
            toast.success(`Policy ${saved} created`);
            onClose();
          },
          onError: (e2) => {
            const field = errorField(e2);
            if (field) setIssues({ [field]: errorMessage(e2, "Auto Scaling refused the policy") });
            else setProblem(errorMessage(e2, "Auto Scaling refused the policy"));
          },
        });
      }}
    >
      <Field>
        <FieldLabel>Type</FieldLabel>
        <RadioRow
          label="Policy type"
          value={kind}
          onChange={(k) => {
            setKind(k);
            setIssues({});
          }}
          options={[
            { value: "TargetTrackingScaling", label: "Target tracking", hint: "Keep a metric at a value" },
            { value: "StepScaling", label: "Step scaling", hint: "Steps by how far an alarm is crossed" },
            { value: "SimpleScaling", label: "Simple scaling", hint: "One change, then a cooldown" },
          ]}
        />
      </Field>
      <TextField id="policy-name" label="Name" value={name} onChange={setName} issue={issues.name} />
      {kind === "TargetTrackingScaling" ? (
        <>
          <Field>
            <FieldLabel>Metric</FieldLabel>
            <RadioRow
              label="Metric"
              value={source}
              onChange={setSource}
              options={[
                { value: "custom", label: "A metric you publish", hint: "Scales here" },
                { value: "predefined", label: "A predefined metric", hint: "No data in the emulator" },
              ]}
            />
          </Field>
          {source === "predefined" ? (
            <>
              <ConsoleSelect label="Predefined metric" value={predefined} onChange={setPredefined} options={PREDEFINED.map((p) => ({ value: p, label: PREDEFINED_LABELS[p] }))} />
              <ConsoleAlert type="warning">The emulator publishes these metrics per instance, never for the group: the policy&apos;s alarms stay Insufficient data, and it never scales here. On AWS it would.</ConsoleAlert>
            </>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="policy-namespace" label="Namespace" value={namespace} onChange={setNamespace} issue={issues["custom.namespace"]} />
                <TextField id="policy-metric" label="Metric name" value={metric} onChange={setMetric} issue={issues["custom.name"]} />
              </div>
              <Field>
                <FieldLabel>Statistic</FieldLabel>
                <ConsoleSelect label="Statistic" value={stat} onChange={setStat} options={STATS.map((s) => ({ value: s, label: s }))} />
              </Field>
              <Field data-invalid={Boolean(issues["custom.dimensions"] ?? Object.keys(issues).find((k) => k.startsWith("custom.dimensions.")))}>
                <FieldLabel htmlFor="policy-dims">Dimensions (optional)</FieldLabel>
                <Textarea id="policy-dims" rows={2} className="font-mono text-[13px]" value={dims} onChange={(e) => setDims(e.target.value)} placeholder="QueueName=orders" />
                <FieldDescription>One Name=Value per line.</FieldDescription>
                <FieldError errors={err(issues["custom.dimensions"] ?? Object.entries(issues).find(([k]) => k.startsWith("custom.dimensions."))?.[1])} />
              </Field>
            </>
          )}
          <TextField id="policy-target" label="Target value" value={target} onChange={setTarget} issue={issues.targetValue ?? issues.predefined} numeric hint="Above it the group adds instances; below it, removes them." />
          <label className="flex cursor-pointer items-start gap-2">
            <Checkbox className="mt-0.5" checked={noScaleIn} onCheckedChange={(on) => setNoScaleIn(Boolean(on))} />
            <span>
              <span className="block font-bold">Disable scale in</span>
              <span className="text-xs text-counter">Only add instances; remove them another way</span>
            </span>
          </label>
        </>
      ) : (
        <Field>
          <FieldLabel>Adjustment</FieldLabel>
          <ConsoleSelect label="Adjustment type" value={adjustmentType} onChange={setAdjustmentType} options={ADJUSTMENT_TYPES.map((t) => ({ value: t, label: ADJUSTMENT_LABELS[t] }))} />
        </Field>
      )}
      {kind === "StepScaling" ? (
        <Field data-invalid={Boolean(issues.steps)}>
          <FieldLabel>Steps</FieldLabel>
          <FieldDescription>Bounds are how far the metric is past the alarm&apos;s threshold. Leave a bound blank for no limit. A negative adjustment removes instances.</FieldDescription>
          <ul aria-label="Steps" className="flex flex-col gap-2">
            {steps.map((s, i) => (
              <li key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-2">
                <Input aria-label={`Step ${i + 1} from`} inputMode="decimal" className="num" placeholder="From" value={s.lower} onChange={(e) => setStep(i, { lower: e.target.value })} />
                <Input aria-label={`Step ${i + 1} to`} inputMode="decimal" className="num" placeholder="To" value={s.upper} onChange={(e) => setStep(i, { upper: e.target.value })} />
                <Input aria-label={`Step ${i + 1} adjustment`} inputMode="numeric" className="num" placeholder="Adjustment" value={s.adjustment} aria-invalid={Boolean(issues[`steps.${i}.adjustment`] ?? issues[`steps.${i}`])} onChange={(e) => setStep(i, { adjustment: e.target.value })} />
                <ConsoleButton type="button" variant="link" disabled={steps.length === 1} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
                  Remove
                </ConsoleButton>
                {issues[`steps.${i}.adjustment`] ?? issues[`steps.${i}`] ? <p className="col-span-4 text-sm text-destructive">{issues[`steps.${i}.adjustment`] ?? issues[`steps.${i}`]}</p> : null}
              </li>
            ))}
          </ul>
          <div>
            <ConsoleButton type="button" disabled={steps.length >= 20} onClick={() => setSteps([...steps, { lower: steps.at(-1)?.upper ?? "", upper: "", adjustment: "1" }])}>
              Add step
            </ConsoleButton>
          </div>
          <FieldError errors={err(issues.steps)} />
        </Field>
      ) : null}
      {kind === "SimpleScaling" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="policy-adjustment" label="Adjustment" value={adjustment} onChange={setAdjustment} issue={issues.scalingAdjustment} numeric hint="Negative removes instances." />
          <TextField id="policy-cooldown" label="Cooldown (seconds, optional)" value={cooldown} onChange={setCooldown} issue={issues.cooldown} numeric hint={`Blank: the group's ${group.defaultCooldown} s.`} />
        </div>
      ) : null}
      {kind !== "TargetTrackingScaling" && adjustmentType === "PercentChangeInCapacity" ? (
        <TextField id="policy-magnitude" label="Minimum change (instances, optional)" value={magnitude} onChange={setMagnitude} issue={issues.minAdjustmentMagnitude} numeric hint="So a small percentage of a small group still changes it." />
      ) : null}
      {kind !== "SimpleScaling" ? <TextField id="policy-warmup" label="Instance warm-up (seconds, optional)" value={warmup} onChange={setWarmup} issue={issues.warmup} numeric hint="A new instance's metrics count only after it." /> : null}
      {kind !== "TargetTrackingScaling" ? <p className="text-counter">Then make an alarm whose action is this policy, or run the policy by hand from the group&apos;s page.</p> : null}
      <Refused problem={problem} title="Auto Scaling refused the policy" />
    </FormDialog>
  );
}

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function ScheduledDialog({ group, onClose }: { group: TGroup; onClose: () => void }) {
  const save = usePutScheduled();
  const [name, setName] = useState("");
  const [when, setWhen] = useState<"once" | "recurring">("once");
  const [start, setStart] = useState("");
  const [recurrence, setRecurrence] = useState("0 9 * * 1-5");
  const [timeZone, setTimeZone] = useState(browserZone);
  const [min, setMin] = useState("");
  const [desired, setDesired] = useState("");
  const [max, setMax] = useState("");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      title="Create scheduled action"
      description={group.name}
      submitLabel="Create action"
      pending={save.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const startIso = start ? new Date(start).toISOString() : undefined;
        const parsed = scheduledSchema.safeParse({
          group: group.name,
          name,
          startTime: when === "once" ? startIso : undefined,
          recurrence: when === "recurring" ? recurrence : undefined,
          timeZone: when === "recurring" ? timeZone : undefined,
          min: optionalNumber(min),
          max: optionalNumber(max),
          desired: optionalNumber(desired),
        });
        if (!parsed.success) return setIssues(issuesOf(parsed.error));
        setIssues({});
        setProblem(null);
        save.mutate(parsed.data, {
          onSuccess: ({ name: saved }) => {
            toast.success(`Scheduled action ${saved} created`);
            onClose();
          },
          onError: (e2) => setProblem(errorMessage(e2, "Auto Scaling refused the scheduled action")),
        });
      }}
    >
      <TextField id="sched-name" label="Name" value={name} onChange={setName} issue={issues.name} />
      <Field>
        <FieldLabel>When</FieldLabel>
        <RadioRow
          label="When"
          value={when}
          onChange={setWhen}
          options={[
            { value: "once", label: "Once", hint: "At a date and time" },
            { value: "recurring", label: "Recurring", hint: "On a cron schedule" },
          ]}
        />
      </Field>
      {when === "once" ? (
        <Field data-invalid={Boolean(issues.startTime)}>
          <FieldLabel htmlFor="sched-start">Start (your time)</FieldLabel>
          <Input id="sched-start" type="datetime-local" className="num" value={start} aria-invalid={Boolean(issues.startTime)} onChange={(e) => setStart(e.target.value)} />
          <FieldDescription>It runs once, then is deleted.</FieldDescription>
          <FieldError errors={err(issues.startTime)} />
        </Field>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="sched-cron" label="Recurrence (cron)" value={recurrence} onChange={setRecurrence} issue={issues.recurrence} hint="Minute, hour, day, month, weekday: 0 9 * * 1-5 is 09:00 on weekdays." />
          <TextField id="sched-tz" label="Time zone" value={timeZone} onChange={setTimeZone} issue={issues.timeZone} hint="An IANA name, such as Asia/Ho_Chi_Minh or UTC." />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField id="sched-min" label="Minimum" value={min} onChange={setMin} issue={issues.min} numeric />
        <TextField id="sched-desired" label="Desired" value={desired} onChange={setDesired} issue={issues.desired} numeric />
        <TextField id="sched-max" label="Maximum" value={max} onChange={setMax} issue={issues.max} numeric />
      </div>
      <p className="text-counter">Leave a number blank to keep the group&apos;s own.</p>
      <Refused problem={problem} title="Auto Scaling refused the scheduled action" />
    </FormDialog>
  );
}

export function HookDialog({ group, onClose }: { group: TGroup; onClose: () => void }) {
  const save = usePutHook();
  const [name, setName] = useState("");
  const [transition, setTransition] = useState<"autoscaling:EC2_INSTANCE_LAUNCHING" | "autoscaling:EC2_INSTANCE_TERMINATING">("autoscaling:EC2_INSTANCE_LAUNCHING");
  const [heartbeat, setHeartbeat] = useState("300");
  const [result, setResult] = useState<"CONTINUE" | "ABANDON">("CONTINUE");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      title="Create lifecycle hook"
      description={group.name}
      submitLabel="Create hook"
      pending={save.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = hookSchema.safeParse({ group: group.name, name, transition, heartbeatTimeout: numberOf(heartbeat), defaultResult: result });
        if (!parsed.success) return setIssues(issuesOf(parsed.error));
        setIssues({});
        setProblem(null);
        save.mutate(parsed.data, {
          onSuccess: ({ name: saved }) => {
            toast.success(`Hook ${saved} created`);
            onClose();
          },
          onError: (e2) => setProblem(errorMessage(e2, "Auto Scaling refused the hook")),
        });
      }}
    >
      <TextField id="hook-name" label="Name" value={name} onChange={setName} issue={issues.name} />
      <Field>
        <FieldLabel>When</FieldLabel>
        <RadioRow
          label="Transition"
          value={transition}
          onChange={setTransition}
          options={[
            { value: "autoscaling:EC2_INSTANCE_LAUNCHING", label: "Launching", hint: "Hold a new instance in Pending:Wait" },
            { value: "autoscaling:EC2_INSTANCE_TERMINATING", label: "Terminating", hint: "Hold it in Terminating:Wait" },
          ]}
        />
      </Field>
      <TextField id="hook-heartbeat" label="Heartbeat timeout (seconds)" value={heartbeat} onChange={setHeartbeat} issue={issues.heartbeatTimeout} numeric hint="30 to 7,200. Without a completion or a heartbeat by then, the default result applies." />
      <Field>
        <FieldLabel>Default result</FieldLabel>
        <RadioRow
          label="Default result"
          value={result}
          onChange={setResult}
          options={[
            { value: "CONTINUE", label: "Continue", hint: "Go on as if completed" },
            { value: "ABANDON", label: "Abandon", hint: "A launching instance is terminated" },
          ]}
        />
      </Field>
      <Refused problem={problem} title="Auto Scaling refused the hook" />
    </FormDialog>
  );
}
