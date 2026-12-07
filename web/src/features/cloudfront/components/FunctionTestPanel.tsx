"use client";

import { Controller } from "react-hook-form";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";

import { useFunctionTest } from "../hooks/use-function-test";

const METHODS = ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"] as const;

/** What the function did: passed the request on (perhaps changed), or answered by itself. */
function verdict(output: unknown): string {
  const o = output as { response?: { statusCode?: number }; request?: { uri?: string } } | null;
  if (o?.response) return `It answered by itself with ${o.response.statusCode ?? "a response"}: the cache and the origin aren't asked.`;
  if (o?.request) return `It passed the request on${o.request.uri ? ` for ${o.request.uri}` : ""}.`;
  return "It returned this:";
}

export function FunctionTestPanel({ names }: { names: string[] }) {
  const t = useFunctionTest(names);
  return (
    <ConsoleContainer title="Test a function" description="Runs a CloudFront Function's development stage on a made-up viewer event, as the edge runs it.">
      <form onSubmit={t.submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-3 xl:grid-cols-[2fr_2fr_1fr_2fr_auto] xl:items-start">
          <Field>
            <FieldLabel>Function</FieldLabel>
            <Controller control={t.form.control} name="name" render={({ field }) => <ConsoleSelect label="Function" value={field.value} onChange={field.onChange} options={names.map((n) => ({ value: n, label: n }))} />} />
          </Field>
          <Field>
            <FieldLabel>Event</FieldLabel>
            <Controller
              control={t.form.control}
              name="event"
              render={({ field }) => (
                <ConsoleSelect
                  label="Event type"
                  value={field.value ?? "viewer-request"}
                  onChange={field.onChange}
                  options={[
                    { value: "viewer-request", label: "Viewer request" },
                    { value: "viewer-response", label: "Viewer response" },
                  ]}
                />
              )}
            />
          </Field>
          <Field>
            <FieldLabel>Method</FieldLabel>
            <Controller control={t.form.control} name="method" render={({ field }) => <ConsoleSelect label="HTTP method" value={field.value ?? "GET"} onChange={field.onChange} options={METHODS.map((m) => ({ value: m, label: m }))} />} />
          </Field>
          <Field data-invalid={Boolean(t.errors.uri)}>
            <FieldLabel htmlFor="fn-uri">URI</FieldLabel>
            <Input id="fn-uri" autoComplete="off" spellCheck={false} aria-invalid={Boolean(t.errors.uri)} {...t.form.register("uri")} />
            <FieldError errors={[t.errors.uri]} />
          </Field>
          <div className="xl:pt-6">
            <ConsoleButton type="submit" variant="primary" disabled={t.pending}>
              {t.pending ? "Running…" : "Test function"}
            </ConsoleButton>
          </div>
        </div>
        {t.error ? (
          <ConsoleAlert type="error" title="The test failed">
            {errorMessage(t.error, "CloudFront didn't run the function")}
          </ConsoleAlert>
        ) : null}
        {t.result ? (
          <div className="flex flex-col gap-2" aria-live="polite">
            {t.result.error ? (
              <ConsoleAlert type="error" title="The function threw">
                {t.result.error}
              </ConsoleAlert>
            ) : (
              <p className="text-sm">
                {verdict(t.result.output)}
                {t.result.utilization !== null ? <span className="text-counter"> Compute utilization {t.result.utilization} of 100.</span> : null}
              </p>
            )}
            {t.result.output !== null ? <JsonBlock text={JSON.stringify(t.result.output, null, 2)} label="Function output" /> : null}
            {t.result.logs.length ? <pre className="overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5">{t.result.logs.join("\n")}</pre> : null}
          </div>
        ) : null}
      </form>
    </ConsoleContainer>
  );
}
