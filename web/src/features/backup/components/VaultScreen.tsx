"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";

import { useDeletePoint, useDeleteVault, useLockVault, useVault } from "../hooks/use-backup";
import { jobHref, VAULTS_HREF } from "../lib/backup";
import type { TRecoveryPoint, TVaultDetail } from "../types";
import { CopyDialog, LockDialog, RestoreDialog } from "./dialogs";
import { BackupNotice, JobState, mono, none, ResourceName, ROOT, stamp } from "./parts";
import { LockState } from "./VaultsScreen";

function LockPanel({ vault }: { vault: TVaultDetail }) {
  const lock = useLockVault();
  const [locking, setLocking] = useState(false);
  const permanent = Boolean(vault.lock?.lockDate);
  return (
    <ConsoleContainer
      title="Vault Lock"
      description="A locked vault refuses to delete a recovery point before the minimum retention, whoever asks."
      actions={
        vault.locked && !permanent ? (
          <ConsoleButton
            disabled={lock.isPending}
            onClick={() =>
              lock.mutate(
                { name: vault.name, remove: true, minDays: 1, maxDays: 0, changeableDays: 0 },
                { onSuccess: () => toast.success(`Lock removed from ${vault.name}`), onError: (e) => toast.error(errorMessage(e, "AWS Backup refused to remove the lock")) },
              )
            }
          >
            Remove lock
          </ConsoleButton>
        ) : vault.locked ? null : (
          <ConsoleButton onClick={() => setLocking(true)}>Lock vault</ConsoleButton>
        )
      }
    >
      <KeyValueGrid
        items={[
          { label: "Status", value: <LockState vault={vault} /> },
          { label: "Minimum retention", value: vault.lock?.minDays ? `${vault.lock.minDays} days` : none },
          { label: "Maximum retention", value: vault.lock?.maxDays ? `${vault.lock.maxDays} days` : none },
          { label: "Permanent from", value: permanent ? stamp(vault.lock?.lockDate ?? null) : vault.locked ? "Never: governance mode can be removed" : none },
        ]}
      />
      {locking ? <LockDialog vault={vault} onClose={() => setLocking(false)} /> : null}
    </ConsoleContainer>
  );
}

function PointsPanel({ vault }: { vault: TVaultDetail }) {
  const router = useRouter();
  const remove = useDeletePoint();
  const [dialog, setDialog] = useState<{ kind: "restore" | "copy" | "delete"; point: TRecoveryPoint } | null>(null);
  const started = (r: { id: string; kind: "backup" | "restore" | "copy" }) => router.push(jobHref(r.kind, r.id));
  const deleting = dialog?.kind === "delete" ? dialog.point : null;
  return (
    <ConsoleContainer title="Recovery points" counter={`(${vault.points.length})`} description="Each backup of a resource. Restore one to get the data back as it was then.">
      <SimpleTable<TRecoveryPoint>
        rows={vault.points}
        keyOf={(p) => p.arn}
        empty="No recovery points. Back up a resource into this vault."
        columns={[
          { header: "Resource", cell: (p) => <ResourceName arn={p.resourceArn} name={p.resourceName} /> },
          { header: "Type", cell: (p) => p.resourceType },
          { header: "Status", cell: (p) => <JobState state={p.status} /> },
          { header: "Created", cell: (p) => stamp(p.created) },
          { header: "Delete after", cell: (p) => (p.deleteAfterDays ? `${p.deleteAfterDays} days` : none) },
          {
            header: "Actions",
            cell: (p) => (
              <span className="flex flex-wrap gap-3">
                {p.restorable ? (
                  <RowAction label={`Restore ${p.resourceName}`} onClick={() => setDialog({ kind: "restore", point: p })}>
                    Restore
                  </RowAction>
                ) : null}
                <RowAction label={`Copy the recovery point of ${p.resourceName}`} onClick={() => setDialog({ kind: "copy", point: p })}>
                  Copy
                </RowAction>
                <RowAction label={`Delete the recovery point of ${p.resourceName}`} onClick={() => setDialog({ kind: "delete", point: p })}>
                  Delete
                </RowAction>
              </span>
            ),
          },
        ]}
      />
      {dialog?.kind === "restore" ? <RestoreDialog point={dialog.point} onClose={() => setDialog(null)} onStarted={started} /> : null}
      {dialog?.kind === "copy" ? <CopyDialog point={dialog.point} onClose={() => setDialog(null)} onStarted={started} /> : null}
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete the recovery point of ${deleting?.resourceName ?? ""}?`}
        description={vault.locked ? "The vault is locked: AWS Backup refuses while the recovery point is younger than the minimum retention." : "The backup is gone for good: it can't be restored after this."}
        confirmText={deleting?.resourceName ?? ""}
        pending={remove.isPending}
        onOpenChange={(open) => (open ? null : setDialog(null))}
        onConfirm={() =>
          deleting &&
          remove.mutate(
            { vault: vault.name, arn: deleting.arn },
            {
              onSuccess: () => {
                toast.success("Recovery point deleted");
                setDialog(null);
              },
              onError: (e) => {
                toast.error(errorMessage(e, "AWS Backup refused to delete the recovery point"));
                setDialog(null);
              },
            },
          )
        }
      />
    </ConsoleContainer>
  );
}

export function VaultScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useVault(name);
  const remove = useDeleteVault();
  const [deleting, setDeleting] = useState(false);
  const v = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Backup vaults"
      sectionHref={VAULTS_HREF}
      name={v?.name ?? name}
      noun="vault"
      missingCode="VAULT_NOT_FOUND"
      notice={<BackupNotice />}
      query={query}
      actions={v ? <ConsoleButton onClick={() => setDeleting(true)}>Delete</ConsoleButton> : null}
    >
      {v ? (
        <>
          <PointsPanel vault={v} />
          <LockPanel vault={v} />
          <ConsoleContainer title="Access policy" description="A resource policy on the vault, such as one that denies DeleteRecoveryPoint. The emulator keeps it but doesn't enforce it.">
            {v.policy ? <JsonBlock text={v.policy} label="Access policy" /> : <p className="text-sm">No access policy.</p>}
          </ConsoleContainer>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Recovery points", value: <span className="num">{v.recoveryPoints}</span> },
                { label: "Encryption key", value: v.encryptionKey ? mono(v.encryptionKey) : none },
                { label: "Created", value: stamp(v.created) },
                { label: "ARN", value: mono(v.arn) },
              ]}
            />
          </ConsoleContainer>
          <ConfirmDeleteDialog
            open={deleting}
            title={`Delete vault ${v.name}?`}
            description={v.recoveryPoints ? `It still holds ${v.recoveryPoints === 1 ? "1 recovery point" : `${v.recoveryPoints} recovery points`}: AWS Backup refuses until they're deleted.` : "The vault is empty."}
            confirmText={v.name}
            pending={remove.isPending}
            onOpenChange={setDeleting}
            onConfirm={() =>
              remove.mutate(v.name, {
                onSuccess: () => {
                  toast.success(`Vault ${v.name} deleted`);
                  router.push(VAULTS_HREF);
                },
                onError: (e) => {
                  toast.error(errorMessage(e, "AWS Backup refused to delete the vault"));
                  setDeleting(false);
                },
              })
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
