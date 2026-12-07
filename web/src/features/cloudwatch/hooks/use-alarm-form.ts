import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { errorMessage } from "@/lib/form-errors";

import { alarmFormSchema, type TAlarmForm } from "../schemas/cloudwatch-schemas";
import type { TAlarm, TMetric } from "../types";
import { usePutAlarm } from "./use-cloudwatch";

/** A field's message, or the first one inside it (a dimension's name or value). */
function firstMessage(e: unknown): string | undefined {
  if (!e || typeof e !== "object") return undefined;
  const m = (e as { message?: unknown }).message;
  if (typeof m === "string" && m) return m;
  for (const v of Object.values(e)) {
    const inner = firstMessage(v);
    if (inner) return inner;
  }
  return undefined;
}

const isTopic = (arn: string) => arn.split(":")[2] === "sns";

/** The dialog shows the first SNS action of each kind; the rest are kept. */
function split(actions: string[]): [string, string[]] {
  const first = actions.find(isTopic) ?? "";
  return [first, actions.filter((a) => a !== first)];
}

export function defaultsOf(alarm: TAlarm | null, metric: TMetric | null): TAlarmForm {
  const m = alarm?.metric ?? (metric ? { ...metric, stat: "Sum", period: 60 } : null);
  const [alarmTopic, otherAlarmActions] = split(alarm?.alarmActions ?? []);
  const [okTopic, otherOkActions] = split(alarm?.okActions ?? []);
  const stat = m?.stat as TAlarmForm["stat"] | undefined;
  return {
    name: alarm?.name ?? "",
    description: "",
    namespace: m?.namespace ?? "",
    metricName: m?.name ?? "",
    dimensions: (m?.dimensions ?? []).map((d) => `${d.name}=${d.value}`).join("\n"),
    stat: stat && ["Sum", "Average", "Minimum", "Maximum", "SampleCount"].includes(stat) ? stat : "Sum",
    period: String(m?.period ?? 60),
    comparison: (alarm?.comparison as TAlarmForm["comparison"] | null) ?? "GreaterThanThreshold",
    threshold: alarm?.threshold === null || alarm?.threshold === undefined ? "" : String(alarm.threshold),
    evaluationPeriods: String(alarm?.evaluationPeriods ?? 1),
    datapointsToAlarm: String(alarm?.datapointsToAlarm ?? 1),
    treatMissing: (alarm?.treatMissing as TAlarmForm["treatMissing"] | null) ?? "missing",
    alarmTopic,
    okTopic,
    otherAlarmActions,
    otherOkActions,
  };
}

export function useAlarmForm(alarm: (TAlarm & { description?: string }) | null, metric: TMetric | null, onDone: (name: string) => void) {
  const put = usePutAlarm();
  const [problem, setProblem] = useState<string | null>(null);
  const form = useForm<TAlarmForm, unknown, z.output<typeof alarmFormSchema>>({
    resolver: zodResolver(alarmFormSchema),
    defaultValues: { ...defaultsOf(alarm, metric), description: alarm?.description ?? "" },
  });
  const submit = form.handleSubmit((body) => {
    setProblem(null);
    put.mutate(body, { onSuccess: ({ name }) => onDone(name), onError: (err) => setProblem(errorMessage(err, "CloudWatch refused the alarm")) });
  });
  const raw = form.formState.errors as Record<string, unknown>;
  const errors: Partial<Record<string, { message?: string }>> = Object.fromEntries(Object.keys(raw).map((k) => [k, { message: firstMessage(raw[k]) }]));
  return { form, submit, errors, problem, pending: put.isPending };
}
