"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { usePutMetricFilter } from "../hooks/use-cloudwatch";
import { metricFilterFormSchema, type TMetricFilterForm } from "../schemas/cloudwatch-schemas";

type TName = Exclude<keyof TMetricFilterForm, "group">;

export function MetricFilterDialog({ group, pattern, onClose }: { group: string; pattern: string; onClose: () => void }) {
  const put = usePutMetricFilter();
  const [problem, setProblem] = useState<string | null>(null);
  const form = useForm<TMetricFilterForm, unknown, z.output<typeof metricFilterFormSchema>>({
    resolver: zodResolver(metricFilterFormSchema),
    defaultValues: { group, name: "", pattern, namespace: "", metricName: "", value: "1", defaultValue: "0" },
  });
  const errors = form.formState.errors;
  const submit = form.handleSubmit((body) => {
    setProblem(null);
    put.mutate(body, {
      onSuccess: () => {
        toast.success(`Metric filter ${body.name} created`);
        onClose();
      },
      onError: (err) => setProblem(errorMessage(err, "CloudWatch Logs refused the filter")),
    });
  });
  const text = (name: TName, label: string, hint: string, extra?: { mono?: boolean; placeholder?: string }) => (
    <Field data-invalid={Boolean(errors[name])}>
      <FieldLabel htmlFor={`filter-${name}`}>{label}</FieldLabel>
      <Input id={`filter-${name}`} autoComplete="off" spellCheck={false} placeholder={extra?.placeholder} className={extra?.mono ? "font-mono text-[13px]" : undefined} aria-invalid={Boolean(errors[name])} {...form.register(name)} />
      <FieldDescription>{hint}</FieldDescription>
      <FieldError errors={[errors[name]]} />
    </Field>
  );
  return (
    <FormDialog title="Create metric filter" description={group} submitLabel="Create filter" pending={put.isPending} onSubmit={submit} onClose={onClose}>
      {text("name", "Filter name", "Unique in this log group.", { placeholder: "errors" })}
      {text("pattern", "Filter pattern", "ERROR for lines containing it, { $.latency > 500 } for JSON lines. Empty matches every line.", { mono: true })}
      {text("namespace", "Metric namespace", "Your own, such as MyApp/Logs.", { placeholder: "MyApp/Logs" })}
      {text("metricName", "Metric name", "Such as Errors. It appears once a line matches.", { placeholder: "Errors" })}
      {text("value", "Metric value", "1 to count lines, or a field such as $.latency to publish its value.", { mono: true })}
      {text("defaultValue", "Default value (optional)", "Published when no line matches, so an alarm sees 0 instead of missing data.")}
      {problem ? (
        <ConsoleAlert type="error" title="CloudWatch Logs refused the filter">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
