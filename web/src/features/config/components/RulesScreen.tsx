"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { errorMessage } from "@/lib/form-errors";

import { useEvaluate, useRules } from "../hooks/use-config";
import { ruleHref } from "../lib/config";
import type { TRuleSummary } from "../types";
import { Compliance, ConfigNotice, mono, none, ROOT, RuleLink, stamp } from "./parts";
import { RuleDialog } from "./RuleDialog";

export function RulesScreen() {
  const router = useRouter();
  const query = useRules();
  const evaluate = useEvaluate();
  const [adding, setAdding] = useState(false);
  const rows = query.data?.rules ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Rules"
      count={query.data ? rows.length : undefined}
      description="Each rule checks the resources Config recorded and marks them compliant or noncompliant. Open a rule to see each resource's result and what decided it."
      notice={<ConfigNotice />}
      query={query}
      actions={
        <>
          <ConsoleButton
            disabled={!rows.length || evaluate.isPending}
            onClick={() =>
              evaluate.mutate(
                { names: rows.slice(0, 25).map((r) => r.name) },
                { onSuccess: () => toast.success("Evaluation started: results arrive within seconds"), onError: (e) => toast.error(errorMessage(e, "Config refused")) },
              )
            }
          >
            Evaluate all
          </ConsoleButton>
          <ConsoleButton variant="primary" onClick={() => setAdding(true)}>
            Add rule
          </ConsoleButton>
        </>
      }
    >
      <SimpleTable<TRuleSummary>
        rows={rows}
        keyOf={(r) => r.arn}
        empty="No rules. Add a managed rule here, or with Terraform or the CLI."
        columns={[
          { header: "Name", cell: (r) => <RuleLink name={r.name} /> },
          {
            header: "Compliance",
            cell: (r) => (
              <span className="flex flex-col gap-0.5">
                <Compliance value={r.compliance} />
                {r.nonCompliant ? <span className="text-xs text-counter">{r.nonCompliant === 1 ? "1 resource" : `${r.nonCompliant} resources`}</span> : null}
              </span>
            ),
          },
          {
            header: "Managed rule",
            cell: (r) => (
              <span className="flex flex-col gap-0.5">
                <span>{r.label}</span>
                {r.answers === false ? <span className="text-xs text-counter">No answer in the emulator</span> : null}
              </span>
            ),
          },
          { header: "Last evaluated", cell: (r) => (r.lastError ? <StatusIndicator type="error">{r.lastError}</StatusIndicator> : stamp(r.lastEvaluation)) },
          { header: "Owner", cell: (r) => (r.owner === "AWS" ? "AWS managed" : r.owner || none) },
          { header: "Identifier", cell: (r) => mono(r.identifier) },
        ]}
      />
      {adding ? <RuleDialog rule={null} onClose={() => setAdding(false)} onSaved={(name) => router.push(ruleHref(name))} /> : null}
    </ListPage>
  );
}
