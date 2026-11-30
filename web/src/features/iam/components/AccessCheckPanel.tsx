"use client";

import { useState } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/form-errors";

import { useSimulation } from "../hooks/use-iam-queries";
import { isNotEnforced } from "../lib/enforcement";
import { simulateSchema, type TSimulateBody } from "../schemas/iam-schemas";
import type { TSimulationResult } from "../types";

const lines = (text: string) => text.split(/[\s,]+/).filter(Boolean);

function Decision({ result }: { result: TSimulationResult }) {
  if (result.decision === "allowed") return <StatusIndicator type="success">Allowed</StatusIndicator>;
  return <StatusIndicator type="error">{result.decision === "explicitDeny" ? "Denied by a policy" : "Denied: nothing allows it"}</StatusIndicator>;
}

/** "Can this identity do that?", answered by the IAM policy simulator. */
export function AccessCheckPanel({ arn }: { arn: string }) {
  const [actions, setActions] = useState("s3:GetObject\nsqs:SendMessage");
  const [resources, setResources] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [asked, setAsked] = useState<TSimulateBody | null>(null);
  const check = useSimulation(asked);
  const error = invalid ?? (check.isError ? errorMessage(check.error, "The check failed") : null);
  const results = check.data?.results ?? [];

  const submit = () => {
    const parsed = simulateSchema.safeParse({ principalArn: arn, actions: lines(actions), resources: lines(resources) });
    if (!parsed.success) {
      setAsked(null);
      return setInvalid(parsed.error.issues[0]?.message ?? "Check the values");
    }
    setInvalid(null);
    if (JSON.stringify(parsed.data) === JSON.stringify(asked)) void check.refetch();
    else setAsked(parsed.data);
  };

  return (
    <ConsoleContainer title="Check access" description="What the policies here, and on groups, allow. This doesn't send any request.">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="check-actions">Actions</FieldLabel>
            <Textarea id="check-actions" spellCheck={false} rows={3} className="border-control font-mono text-[13px]" value={actions} onChange={(e) => setActions(e.target.value)} />
            <FieldDescription>One per line, such as s3:GetObject.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="check-resources">
              Resources <span className="font-normal text-counter">- optional</span>
            </FieldLabel>
            <Textarea id="check-resources" spellCheck={false} rows={3} placeholder="arn:aws:s3:::my-bucket/*" className="border-control font-mono text-[13px]" value={resources} onChange={(e) => setResources(e.target.value)} />
            <FieldDescription>ARNs, one per line. Empty checks every resource.</FieldDescription>
          </Field>
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
        <div>
          <ConsoleButton type="submit" disabled={check.isFetching}>
            {check.isFetching ? "Checking…" : "Check access"}
          </ConsoleButton>
        </div>
      </form>
      {check.data && !check.isError ? (
        <div className="pt-4">
          <SimpleTable
            rows={results}
            keyOf={(r) => `${r.action} ${r.resource}`}
            empty="No answer."
            columns={[
              { header: "Action", cell: (r) => <span className="font-mono text-[13px]">{r.action}</span> },
              { header: "Resource", cell: (r) => <span className="font-mono text-[13px]">{r.resource}</span> },
              { header: "Policies say", cell: (r) => <Decision result={r} /> },
              { header: "Because of", cell: (r) => r.matched.join(", ") || "-" },
              {
                header: "In the emulator",
                cell: (r) => (isNotEnforced(r.action) ? <StatusIndicator type="warning">Always allowed: not enforced</StatusIndicator> : "-"),
              },
            ]}
          />
        </div>
      ) : null}
    </ConsoleContainer>
  );
}
