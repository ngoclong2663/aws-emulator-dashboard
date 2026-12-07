"use client";

import type { ReactNode } from "react";
import { Controller } from "react-hook-form";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { useTestRecord } from "../hooks/use-test-record";
import { POLICY_LABELS } from "../lib/route53";
import { VIEWERS } from "../lib/viewers";
import type { TAnswerRecord, TTestResult } from "../types";
import { HealthCheckLink } from "./parts";

const TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SOA", "SRV", "CAA", "PTR"] as const;
const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);

function Answer({ title, code, values, children }: { title: string; code: string; values: string[]; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <h3 className="text-sm font-bold">{title}</h3>
      <StatusIndicator type={code === "NOERROR" ? (values.length ? "success" : "warning") : "error"}>
        {code}
        {code === "NOERROR" && !values.length ? ": no records of this type" : ""}
      </StatusIndicator>
      {values.length ? (
        <ul className="font-mono text-[13px] leading-5 break-all">
          {values.map((v) => (
            <li key={v}>{v}</li>
          ))}
        </ul>
      ) : null}
      {children}
    </div>
  );
}

function Result({ r }: { r: TTestResult }) {
  const differs = r.aws.policy !== "weighted" && (r.aws.code !== r.emulator.code || !same(r.aws.values, r.emulator.values));
  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      <div className="grid gap-3 md:grid-cols-2">
        <Answer title="The emulator's DNS answered" code={r.emulator.code} values={r.emulator.values}>
          {r.emulator.nameServer ? <p className="text-xs text-counter">From its name server {r.emulator.nameServer}</p> : null}
        </Answer>
        <Answer title="AWS would answer" code={r.aws.code} values={r.aws.values}>
          <p className="text-sm">{r.aws.reason}</p>
        </Answer>
      </div>
      {differs ? (
        <ConsoleAlert type="warning" title="The answers differ">
          {r.aws.policy === "failover" || r.aws.policy === "latency" || r.aws.policy === "geolocation"
            ? `The emulator doesn't apply ${POLICY_LABELS[r.aws.policy].toLowerCase()} routing; on AWS the viewer gets the answer on the right.`
            : "The emulator's DNS and AWS's documented rules disagree here; trust the answer on the right for the exam."}
        </ConsoleAlert>
      ) : null}
      {r.aws.records.length > 1 || (r.aws.records[0]?.healthy ?? null) !== null ? (
        <SimpleTable<TAnswerRecord>
          rows={r.aws.records}
          keyOf={(a) => a.setId ?? a.values.join(",")}
          empty="No records."
          columns={[
            { header: "Record ID", cell: (a) => a.setId ?? <span className="text-counter">-</span> },
            { header: "Value", cell: (a) => <span className="font-mono text-[13px] break-all">{a.values.join(", ")}</span> },
            ...(r.aws.policy === "weighted" ? [{ header: "Share", numeric: true, cell: (a: TAnswerRecord) => (a.share === null ? "-" : `${Math.round(a.share * 1000) / 10}%`) }] : []),
            {
              header: "Health",
              cell: (a) =>
                a.healthy === null ? (
                  <span className="text-counter">No check</span>
                ) : (
                  <span className="flex flex-col">
                    <StatusIndicator type={a.healthy ? "success" : "error"}>{a.healthy ? "Healthy" : "Unhealthy"}</StatusIndicator>
                    {a.healthCheckId ? <HealthCheckLink id={a.healthCheckId} name="View check" /> : null}
                  </span>
                ),
            },
            { header: "In the answer", cell: (a) => (a.chosen ? <StatusIndicator type="success">Yes</StatusIndicator> : <span className="text-counter">{a.note ?? "No"}</span>) },
          ]}
        />
      ) : null}
    </div>
  );
}

export function TestRecordPanel({ zoneId, zoneName }: { zoneId: string; zoneName: string }) {
  const t = useTestRecord(zoneId, zoneName);
  return (
    <ConsoleContainer title="Test record" description="Asks the emulator's DNS, and works out what AWS would answer a viewer in the chosen place, with each record's health.">
      <form onSubmit={t.submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-3 lg:grid-cols-[2fr_1fr_2fr_auto] lg:items-start">
          <Field data-invalid={Boolean(t.errors.name)}>
            <FieldLabel htmlFor="test-name">Record name</FieldLabel>
            <Input id="test-name" autoComplete="off" spellCheck={false} aria-invalid={Boolean(t.errors.name)} {...t.form.register("name")} />
            <FieldError errors={[t.errors.name]} />
          </Field>
          <Field>
            <FieldLabel>Type</FieldLabel>
            <Controller control={t.form.control} name="type" render={({ field }) => <ConsoleSelect label="Record type to test" value={field.value} onChange={field.onChange} options={TYPES.map((x) => ({ value: x, label: x }))} />} />
          </Field>
          <Field>
            <FieldLabel>Viewer in</FieldLabel>
            <Controller
              control={t.form.control}
              name="country"
              render={({ field }) => <ConsoleSelect label="Where the viewer is" value={field.value} onChange={field.onChange} options={VIEWERS.map((v) => ({ value: v.country, label: `${v.name}, nearest ${v.region}` }))} />}
            />
          </Field>
          <div className="lg:pt-6">
            <ConsoleButton type="submit" variant="primary" disabled={t.pending}>
              {t.pending ? "Asking…" : "Get response"}
            </ConsoleButton>
          </div>
        </div>
        {t.error ? (
          <ConsoleAlert type="error" title="The test failed">
            {errorMessage(t.error, "Route 53 didn't answer")}
          </ConsoleAlert>
        ) : null}
        {t.result ? <Result r={t.result} /> : null}
      </form>
    </ConsoleContainer>
  );
}
