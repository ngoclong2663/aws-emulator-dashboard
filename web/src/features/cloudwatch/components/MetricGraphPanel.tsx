"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { useMetricData, usePutMetric } from "../hooks/use-cloudwatch";
import { alarmHref, dimensionsText, periodText, rangeText } from "../lib/cloudwatch";
import { PERIODS, RANGES, STATS, type TMetricDataBody } from "../schemas/cloudwatch-schemas";
import type { TMetric } from "../types";
import { AlarmDialog } from "./AlarmDialog";
import { MetricChart } from "./MetricChart";

type TStat = (typeof STATS)[number];

function TestValue({ metric }: { metric: TMetric }) {
  const put = usePutMetric();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="flex flex-col gap-3 border-t border-border pt-4 lg:flex-row lg:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        if (!/^-?\d+(\.\d+)?$/.test(value.trim())) return setError("Enter a number");
        setError(null);
        put.mutate(
          { namespace: metric.namespace, name: metric.name, dimensions: metric.dimensions, value: Number(value) },
          { onSuccess: () => toast.success(`Sent ${value.trim()} to ${metric.name}`), onError: (err) => setError(errorMessage(err, "CloudWatch refused the value")) },
        );
      }}
    >
      <Field data-invalid={Boolean(error)} className="lg:max-w-xs">
        <FieldLabel htmlFor="test-value">Send a test value</FieldLabel>
        <Input id="test-value" inputMode="decimal" autoComplete="off" placeholder="50" value={value} aria-invalid={Boolean(error)} onChange={(e) => setValue(e.target.value)} />
        <FieldDescription>One datapoint, now, with these dimensions. Alarms see it at their next evaluation.</FieldDescription>
        <FieldError errors={error ? [{ message: error }] : []} />
      </Field>
      <div className="lg:pt-6">
        <ConsoleButton type="submit" disabled={put.isPending}>
          {put.isPending ? "Sending…" : "Send value"}
        </ConsoleButton>
      </div>
    </form>
  );
}

export function MetricGraphPanel({ metric }: { metric: TMetric }) {
  const router = useRouter();
  const [stat, setStat] = useState<TStat>(metric.namespace.startsWith("AWS/") ? "Average" : "Sum");
  const [period, setPeriod] = useState(60);
  const [minutes, setMinutes] = useState(60);
  const [creating, setCreating] = useState(false);
  const body: TMetricDataBody = { namespace: metric.namespace, name: metric.name, dimensions: metric.dimensions, stat, period, minutes };
  const data = useMetricData(body);
  /** The graph ends when its datapoints were read. */
  const to = data.dataUpdatedAt;
  const custom = !metric.namespace.startsWith("AWS/");
  return (
    <ConsoleContainer
      title={metric.name}
      description={metric.dimensions.length ? dimensionsText(metric.dimensions) : "No dimensions"}
      actions={<ConsoleButton onClick={() => setCreating(true)}>Create alarm</ConsoleButton>}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <ConsoleSelect label="Statistic" value={stat} onChange={setStat} className="sm:w-40" options={STATS.map((s) => ({ value: s, label: s }))} />
          <ConsoleSelect label="Period" value={String(period)} onChange={(v) => setPeriod(Number(v))} className="sm:w-32" options={PERIODS.map((p) => ({ value: String(p), label: periodText(p) }))} />
          <ConsoleSelect label="Time range" value={String(minutes)} onChange={(v) => setMinutes(Number(v))} className="sm:w-32" options={RANGES.map((m) => ({ value: String(m), label: rangeText(m) }))} />
        </div>
        {data.error ? <p className="text-negative">{errorMessage(data.error, "The datapoints couldn't be read")}</p> : null}
        <MetricChart points={data.data?.points ?? []} from={to - minutes * 60_000} to={to} period={period} label={`${stat} of ${metric.name}`} stale={data.isPlaceholderData} />
        {custom ? <TestValue metric={metric} /> : null}
      </div>
      {creating ? <AlarmDialog alarm={null} metric={metric} onClose={() => setCreating(false)} onSaved={(name) => router.push(alarmHref(name))} /> : null}
    </ConsoleContainer>
  );
}
