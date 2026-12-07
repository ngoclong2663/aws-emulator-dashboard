"use client";

import { Controller, useWatch } from "react-hook-form";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useTopics } from "@/features/sns/hooks/use-sns";

import { useAlarmForm } from "../hooks/use-alarm-form";
import { MISSING_LABELS, periodText } from "../lib/cloudwatch";
import { COMPARISONS, MISSING, PERIODS, STATS } from "../schemas/cloudwatch-schemas";
import type { TAlarm, TMetric } from "../types";

const COMPARISON_LABELS: Record<string, string> = {
  GreaterThanThreshold: "Greater than (>)",
  GreaterThanOrEqualToThreshold: "Greater than or equal (>=)",
  LessThanThreshold: "Less than (<)",
  LessThanOrEqualToThreshold: "Less than or equal (<=)",
};

const MISSING_HINTS: Record<string, string> = {
  missing: "The alarm looks further back; with nothing found it goes to Insufficient data.",
  notBreaching: "A silent metric counts as good: the alarm goes back to OK.",
  breaching: "A silent metric counts as bad: use it when silence means trouble, such as a heartbeat.",
  ignore: "The alarm keeps its state until data comes back.",
};

const Err = ({ message }: { message?: string }) => <FieldError errors={message ? [{ message }] : []} />;

type TProps = { alarm: (TAlarm & { description?: string }) | null; metric?: TMetric | null; onClose: () => void; onSaved: (name: string) => void };

export function AlarmDialog({ alarm, metric = null, onClose, onSaved }: TProps) {
  const { form, submit, errors, problem, pending } = useAlarmForm(alarm, metric, (name) => {
    onSaved(name);
    onClose();
  });
  const topics = useTopics();
  const [treatMissing, others] = useWatch({ control: form.control, name: ["treatMissing", "otherAlarmActions"] });
  const topicOptions = [{ value: "", label: "None" }, ...(topics.data?.topics ?? []).map((t) => ({ value: t.arn, label: t.name }))];
  const err = (name: string) => errors[name]?.message;
  const text = (name: "name" | "namespace" | "metricName" | "threshold" | "evaluationPeriods" | "datapointsToAlarm", label: string, hint?: string, extra?: { disabled?: boolean; numeric?: boolean; placeholder?: string }) => (
    <Field data-invalid={Boolean(err(name))}>
      <FieldLabel htmlFor={`alarm-${name}`}>{label}</FieldLabel>
      <Input id={`alarm-${name}`} autoComplete="off" spellCheck={false} disabled={extra?.disabled} inputMode={extra?.numeric ? "decimal" : undefined} placeholder={extra?.placeholder} aria-invalid={Boolean(err(name))} {...form.register(name)} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      <Err message={err(name)} />
    </Field>
  );
  return (
    <FormDialog title={alarm ? "Edit alarm" : "Create alarm"} description={alarm ? alarm.name : "A metric alarm. Composite alarms are made with the CLI or Terraform."} submitLabel={alarm ? "Save changes" : "Create alarm"} pending={pending} onSubmit={submit} onClose={onClose}>
      {text("name", "Alarm name", undefined, { disabled: Boolean(alarm) })}
      <Field data-invalid={Boolean(err("description"))}>
        <FieldLabel htmlFor="alarm-description">Description (optional)</FieldLabel>
        <Input id="alarm-description" autoComplete="off" aria-invalid={Boolean(err("description"))} {...form.register("description")} />
        <Err message={err("description")} />
      </Field>
      {text("namespace", "Namespace", "Such as AWS/SQS, or your own, such as MyApp.")}
      {text("metricName", "Metric name", "Such as ApproximateNumberOfMessagesVisible.")}
      <Field data-invalid={Boolean(err("dimensions"))}>
        <FieldLabel htmlFor="alarm-dimensions">Dimensions</FieldLabel>
        <Textarea id="alarm-dimensions" spellCheck={false} className="h-16 resize-y rounded-lg border-control font-mono text-[13px] leading-5" aria-invalid={Boolean(err("dimensions"))} {...form.register("dimensions")} />
        <FieldDescription>Name=Value, one a line, such as QueueName=orders. They must match the metric&apos;s exactly, or the alarm watches nothing.</FieldDescription>
        <Err message={err("dimensions")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>Statistic</FieldLabel>
          <Controller control={form.control} name="stat" render={({ field }) => <ConsoleSelect label="Statistic" value={field.value} onChange={field.onChange} options={STATS.map((s) => ({ value: s, label: s }))} />} />
        </Field>
        <Field data-invalid={Boolean(err("period"))}>
          <FieldLabel>Period</FieldLabel>
          <Controller control={form.control} name="period" render={({ field }) => <ConsoleSelect label="Period" value={field.value} onChange={field.onChange} options={PERIODS.map((p) => ({ value: String(p), label: periodText(p) }))} />} />
          <Err message={err("period")} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>Condition</FieldLabel>
          <Controller control={form.control} name="comparison" render={({ field }) => <ConsoleSelect label="Condition" value={field.value} onChange={field.onChange} options={COMPARISONS.map((c) => ({ value: c, label: COMPARISON_LABELS[c] }))} />} />
        </Field>
        {text("threshold", "Threshold", undefined, { numeric: true, placeholder: "10" })}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {text("datapointsToAlarm", "Datapoints to alarm", undefined, { numeric: true })}
        {text("evaluationPeriods", "Out of the last (periods)", undefined, { numeric: true })}
      </div>
      <FieldDescription>M out of N: 2 out of 3 rides out one bad period; 1 out of 1 reacts at once.</FieldDescription>
      <Field>
        <FieldLabel>Missing data</FieldLabel>
        <Controller control={form.control} name="treatMissing" render={({ field }) => <ConsoleSelect label="Missing data" value={field.value} onChange={field.onChange} options={MISSING.map((m) => ({ value: m, label: MISSING_LABELS[m] }))} />} />
        <FieldDescription>{MISSING_HINTS[treatMissing]}</FieldDescription>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={Boolean(err("alarmActions"))}>
          <FieldLabel>Notify on In alarm</FieldLabel>
          <Controller control={form.control} name="alarmTopic" render={({ field }) => <ConsoleSelect label="Topic to notify on In alarm" value={field.value} onChange={field.onChange} options={topicOptions} />} />
          <Err message={err("alarmActions")} />
        </Field>
        <Field data-invalid={Boolean(err("okActions"))}>
          <FieldLabel>Notify on OK</FieldLabel>
          <Controller control={form.control} name="okTopic" render={({ field }) => <ConsoleSelect label="Topic to notify on OK" value={field.value} onChange={field.onChange} options={topicOptions} />} />
          <Err message={err("okActions")} />
        </Field>
      </div>
      {others.length ? <FieldDescription>{others.length === 1 ? "One other action is kept as it is." : `${others.length} other actions are kept as they are.`}</FieldDescription> : null}
      {problem ? (
        <ConsoleAlert type="error" title="CloudWatch refused the alarm">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
