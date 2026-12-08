"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { roleHref } from "@/features/stepfunctions/lib/stepfunctions";
import { errorMessage } from "@/lib/form-errors";

import { useDeletePlan, useDeleteSelection, usePlan } from "../hooks/use-backup";
import { PLANS_HREF } from "../lib/backup";
import type { TPlan, TRule, TSelection } from "../types";
import { PlanDialog, SelectionDialog } from "./dialogs";
import { BackupNotice, CheckList, linkClass, mono, none, ResourceName, ROOT, stamp, VaultLink } from "./parts";

const days = (n: number | null) => (n ? `${n} days` : none);

function SelectionsPanel({ plan }: { plan: TPlan }) {
  const remove = useDeleteSelection();
  const [adding, setAdding] = useState(false);
  return (
    <ConsoleContainer
      title="Resource assignments"
      counter={`(${plan.selections.length})`}
      description="What the plan backs up: resources with a tag, or listed by ARN. Matches are read from each resource now."
      actions={<ConsoleButton onClick={() => setAdding(true)}>Assign resources</ConsoleButton>}
    >
      <SimpleTable<TSelection>
        rows={plan.selections}
        keyOf={(s) => s.id}
        empty="No resources assigned: the plan backs up nothing."
        columns={[
          { header: "Name", cell: (s) => <span className="font-bold break-all">{s.name}</span> },
          {
            header: "Picks",
            cell: (s) =>
              s.tags.length ? mono(s.tags.map((t) => `${t.key}=${t.value}`).join(" or ")) : <span className="break-all">{s.resources.length} by ARN</span>,
          },
          {
            header: "Matches now",
            cell: (s) =>
              s.matches.length ? (
                <span className="flex flex-col gap-0.5">
                  {s.matches.map((m) => (
                    <ResourceName key={m.arn} arn={m.arn} name={`${m.name} (${m.type})`} />
                  ))}
                </span>
              ) : (
                <span className="text-sm">None</span>
              ),
          },
          {
            header: "IAM role",
            cell: (s) => {
              const name = s.roleArn.split("/").pop() ?? s.roleArn;
              return (
                <Link href={roleHref(name)} className={linkClass}>
                  {name}
                </Link>
              );
            },
          },
          {
            header: "Actions",
            cell: (s) => (
              <RowAction
                label={`Delete resource assignment ${s.name}`}
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(
                    { planId: plan.id, id: s.id },
                    { onSuccess: () => toast.success(`Assignment ${s.name} deleted`), onError: (e) => toast.error(errorMessage(e, "AWS Backup refused to delete the assignment")) },
                  )
                }
              >
                Delete
              </RowAction>
            ),
          },
        ]}
      />
      {adding ? <SelectionDialog planId={plan.id} onClose={() => setAdding(false)} /> : null}
    </ConsoleContainer>
  );
}

export function PlanScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = usePlan(id);
  const remove = useDeletePlan();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const p = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Backup plans"
      sectionHref={PLANS_HREF}
      name={p?.name ?? id}
      noun="plan"
      missingCode="PLAN_NOT_FOUND"
      notice={<BackupNotice />}
      query={query}
      actions={
        p ? (
          <>
            <ConsoleButton onClick={() => setDialog("delete")}>Delete</ConsoleButton>
            <ConsoleButton onClick={() => setDialog("edit")}>Edit</ConsoleButton>
          </>
        ) : null
      }
    >
      {p ? (
        <>
          <ConsoleContainer title="What does it protect?" description="Read from the plan's rules, its vaults and the resources its assignments pick.">
            <CheckList checks={p.checks} label="Checks for this plan" />
          </ConsoleContainer>
          <ConsoleContainer title="Rules" counter={`(${p.rules.length})`}>
            <SimpleTable<TRule>
              rows={p.rules}
              keyOf={(r) => r.name}
              empty="No rules."
              columns={[
                { header: "Name", cell: (r) => <span className="font-bold">{r.name}</span> },
                { header: "Vault", cell: (r) => <VaultLink name={r.vault} /> },
                { header: "Schedule", cell: (r) => (r.schedule ? mono(r.schedule) : "On demand") },
                { header: "Start within", cell: (r) => (r.startWindowMinutes ? `${r.startWindowMinutes} min` : none) },
                { header: "Cold storage after", cell: (r) => days(r.coldAfterDays) },
                { header: "Delete after", cell: (r) => days(r.deleteAfterDays) },
              ]}
            />
          </ConsoleContainer>
          <SelectionsPanel plan={p} />
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Created", value: stamp(p.created) },
                { label: "Last run", value: stamp(p.lastRun) },
                { label: "Version", value: mono(p.version) },
                { label: "ARN", value: mono(p.arn) },
              ]}
            />
          </ConsoleContainer>
          {dialog === "edit" ? <PlanDialog plan={p} onClose={() => setDialog(null)} onSaved={() => undefined} /> : null}
          <ConfirmDeleteDialog
            open={dialog === "delete"}
            title={`Delete plan ${p.name}?`}
            description="Its resource assignments go first, then the plan. Recovery points it made stay in their vaults."
            confirmText={p.name}
            pending={remove.isPending}
            onOpenChange={(open) => setDialog(open ? "delete" : null)}
            onConfirm={() =>
              remove.mutate(p.id, {
                onSuccess: () => {
                  toast.success(`Plan ${p.name} deleted`);
                  router.push(PLANS_HREF);
                },
                onError: (e) => toast.error(errorMessage(e, "AWS Backup refused to delete the plan")),
              })
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
