"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { errorMessage } from "@/lib/form-errors";

import { useDeleteRule, useEvaluate, useRule } from "../hooks/use-config";
import { resourceHref, RULES_HREF } from "../lib/config";
import { typeLabel } from "../lib/rules";
import type { TRule, TRuleResult } from "../types";
import { CheckList, Compliance, ConfigNotice, linkClass, mono, none, ROOT, stamp } from "./parts";
import { RuleDialog } from "./RuleDialog";

function VerdictPanel({ rule }: { rule: TRule }) {
  return (
    <ConsoleContainer title="Is it compliant?" description="Read from the rule's results, the recorder and the resources themselves.">
      <div className="flex flex-col gap-3">
        <p aria-label="Verdict" className="max-w-[75ch] font-bold">
          {rule.verdict}
        </p>
        <CheckList checks={rule.checks} label="Checks for this rule" />
      </div>
    </ConsoleContainer>
  );
}

function ResultsPanel({ rule }: { rule: TRule }) {
  return (
    <ConsoleContainer title="Results" counter={`(${rule.results.length})`} description="One result per resource in scope, noncompliant first. The reason is read from the resource now; Config itself gives none.">
      <SimpleTable<TRuleResult>
        rows={rule.results}
        keyOf={(r) => `${r.type}|${r.id}`}
        empty={rule.lastEvaluation ? "No resources in scope." : "Not evaluated yet. Choose Evaluate."}
        columns={[
          {
            header: "Resource",
            cell: (r) => (
              <Link href={resourceHref(r.type, r.id)} className={`${linkClass} break-all`}>
                {r.name}
              </Link>
            ),
          },
          { header: "Type", cell: (r) => r.typeLabel },
          { header: "Compliance", cell: (r) => <Compliance value={r.compliance} /> },
          { header: "Why", cell: (r) => (r.reason ? <span className="block max-w-[50ch]">{r.reason}</span> : none) },
          { header: "Evaluated", cell: (r) => stamp(r.time) },
        ]}
      />
    </ConsoleContainer>
  );
}

function DetailsPanel({ rule }: { rule: TRule }) {
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "Managed rule", value: rule.label },
          { label: "Identifier", value: mono(rule.identifier) },
          { label: "What it checks", value: rule.description || none },
          { label: "Scope", value: rule.scopeTypes.length ? rule.scopeTypes.map(typeLabel).join(", ") : "The account" },
          { label: "Trigger", value: rule.trigger },
          { label: "Parameters", value: rule.params.length ? rule.params.map((p) => `${p.key} = ${p.value}`).join("; ") : none },
          { label: "Last evaluated", value: stamp(rule.lastEvaluation) },
          { label: "Last error", value: rule.lastError ?? none },
          { label: "ARN", value: mono(rule.arn) },
        ]}
      />
    </ConsoleContainer>
  );
}

export function RuleScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useRule(name);
  const remove = useDeleteRule();
  const evaluate = useEvaluate();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const r = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Rules"
      sectionHref={RULES_HREF}
      name={r?.name ?? name}
      noun="rule"
      missingCode="RULE_NOT_FOUND"
      notice={<ConfigNotice />}
      query={query}
      actions={
        r ? (
          <>
            <ConsoleButton onClick={() => setDialog("delete")}>Delete</ConsoleButton>
            <ConsoleButton onClick={() => setDialog("edit")}>Edit</ConsoleButton>
            <ConsoleButton
              variant="primary"
              disabled={evaluate.isPending}
              onClick={() =>
                evaluate.mutate(
                  { names: [r.name] },
                  { onSuccess: () => toast.success(`Evaluating ${r.name}: choose Refresh in a few seconds`), onError: (e) => toast.error(errorMessage(e, "Config refused")) },
                )
              }
            >
              Evaluate
            </ConsoleButton>
          </>
        ) : null
      }
    >
      {r ? (
        <>
          <VerdictPanel rule={r} />
          <ResultsPanel rule={r} />
          <DetailsPanel rule={r} />
          <PairsPanel title="Tags" pairs={r.tags} empty="No tags." />
          {dialog === "edit" ? <RuleDialog rule={r} onClose={() => setDialog(null)} onSaved={() => undefined} /> : null}
          <ConfirmDeleteDialog
            open={dialog === "delete"}
            title={`Delete rule ${r.name}?`}
            description="Its results go with it. The resources and their history stay."
            confirmText={r.name}
            pending={remove.isPending}
            onOpenChange={(open) => setDialog(open ? "delete" : null)}
            onConfirm={() =>
              remove.mutate(r.name, {
                onSuccess: () => {
                  toast.success(`Rule ${r.name} deleted`);
                  router.push(RULES_HREF);
                },
                onError: (e) => toast.error(errorMessage(e, "Config refused to delete the rule")),
              })
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
