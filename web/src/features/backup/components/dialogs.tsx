"use client";

import { useState } from "react";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";

import { usePutPlan, usePutSelection, usePutVault, useResources, useStartBackup, useStartCopy, useStartRestore, useLockVault } from "../hooks/use-backup";
import { BACKUP_POLICY, RESTORE_POLICY } from "../lib/backup";
import { backupJobSchema, copySchema, lockSchema, planSchema, restoreSchema, selectionSchema, vaultSchema } from "../schemas/backup-schemas";
import type { TJobKind, TPlan, TRecoveryPoint, TResource, TVault } from "../types";
import { err, RoleSelect, Toggle, VaultSelect } from "./parts";

type TStarted = (r: { id: string; kind: TJobKind }) => void;

/** A number field's text as a number, or as typed when it isn't one (the schema says why). */
const numberOf = (text: string) => (text.trim() === "" ? 0 : Number.isNaN(Number(text)) ? text : Number(text));

export function BackupDialog({ resource, onClose, onStarted }: { resource: TResource | null; onClose: () => void; onStarted: TStarted }) {
  const start = useStartBackup();
  const f = useDialogSave(start, "AWS Backup refused the backup");
  const resources = useResources();
  const [resourceArn, setResourceArn] = useState(resource?.arn ?? "");
  const [vault, setVault] = useState("");
  const [roleArn, setRoleArn] = useState("");
  const options = (resources.data?.resources ?? []).map((r) => ({ value: r.arn, label: `${r.name} (${r.type})` }));
  const picked = (resources.data?.resources ?? []).find((r) => r.arn === resourceArn) ?? resource;
  return (
    <FormDialog
      title="Back up now"
      description="An on-demand backup: AWS Backup assumes the role, makes a recovery point of the resource and keeps it in the vault."
      submitLabel="Back up now"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(backupJobSchema, { vault, resourceArn, roleArn }, { toast: () => "Backup job started", then: (r) => (onStarted(r), onClose()) });
      }}
    >
      <Refused problem={f.problem} title="Not started" />
      <Field data-invalid={Boolean(f.issues.resourceArn)}>
        <FieldLabel>Resource</FieldLabel>
        {options.length ? (
          <ConsoleSelect label="Resource" value={resourceArn} onChange={setResourceArn} options={options} />
        ) : (
          <p className="text-sm">{resources.isPending ? "Loading the resources…" : "No DynamoDB tables, buckets, volumes or file systems yet."}</p>
        )}
        <FieldDescription>{picked && !picked.restorable ? `The emulator records a ${picked.type} backup but keeps no data: it can't be restored.` : "DynamoDB tables are backed up for real, and can be restored to a new table."}</FieldDescription>
        <FieldError errors={err(f.issues.resourceArn)} />
      </Field>
      <VaultSelect value={vault} onChange={setVault} issue={f.issues.vault} hint="Where the recovery point is kept." />
      <RoleSelect value={roleArn} onChange={setRoleArn} issue={f.issues.roleArn} hint={`AWS Backup acts as this role: it needs ${BACKUP_POLICY}, or the job fails.`} />
    </FormDialog>
  );
}

export function RestoreDialog({ point, onClose, onStarted }: { point: TRecoveryPoint; onClose: () => void; onStarted: TStarted }) {
  const start = useStartRestore();
  const f = useDialogSave(start, "AWS Backup refused the restore");
  const [tableName, setTableName] = useState(`${point.resourceName}-restored`);
  const [roleArn, setRoleArn] = useState("");
  return (
    <FormDialog
      title={`Restore ${point.resourceName}`}
      description="A restore always makes a new table, with the items the table held when the backup ran. The original table isn't touched."
      submitLabel="Restore"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(restoreSchema, { recoveryPointArn: point.arn, roleArn, tableName }, { toast: () => "Restore job started", then: (r) => (onStarted(r), onClose()) });
      }}
    >
      <Refused problem={f.problem} title="Not started" />
      <TextField id="restore-table" label="New table name" value={tableName} onChange={setTableName} issue={f.issues.tableName} hint="No table may have this name yet." mono />
      <RoleSelect value={roleArn} onChange={setRoleArn} issue={f.issues.roleArn} hint={`On AWS it needs ${RESTORE_POLICY}. The emulator doesn't check a restore's role.`} />
    </FormDialog>
  );
}

export function CopyDialog({ point, onClose, onStarted }: { point: TRecoveryPoint; onClose: () => void; onStarted: TStarted }) {
  const start = useStartCopy();
  const f = useDialogSave(start, "AWS Backup refused the copy");
  const [targetVault, setTargetVault] = useState("");
  const [roleArn, setRoleArn] = useState("");
  return (
    <FormDialog
      title="Copy recovery point"
      description="Keeps a second copy in another vault: on AWS, often in another region or account, so one mistake or attack can't delete both."
      submitLabel="Copy"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(copySchema, { recoveryPointArn: point.arn, sourceVault: point.vault, targetVault, roleArn }, { toast: () => "Copy job started", then: (r) => (onStarted(r), onClose()) });
      }}
    >
      <Refused problem={f.problem} title="Not started" />
      <VaultSelect label="Destination vault" value={targetVault} onChange={setTargetVault} issue={f.issues.targetVault} except={point.vault} />
      <RoleSelect value={roleArn} onChange={setRoleArn} issue={f.issues.roleArn} hint={`It needs ${BACKUP_POLICY}.`} />
    </FormDialog>
  );
}

export function VaultDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (name: string) => void }) {
  const put = usePutVault();
  const f = useDialogSave(put, "AWS Backup refused the vault");
  const [name, setName] = useState("");
  return (
    <FormDialog
      title="Create backup vault"
      description="A vault holds recovery points, encrypted with a KMS key. Its own access policy and Vault Lock protect them."
      submitLabel="Create vault"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(vaultSchema, { name }, { toast: (r) => `Vault ${r.name} created`, then: (r) => (onSaved(r.name), onClose()) });
      }}
    >
      <Refused problem={f.problem} title="Not created" />
      <TextField id="vault-name" label="Name" value={name} onChange={setName} issue={f.issues.name} hint="2 to 50 letters, numbers, dashes and underscores." />
    </FormDialog>
  );
}

export function LockDialog({ vault, onClose }: { vault: TVault; onClose: () => void }) {
  const lock = useLockVault();
  const f = useDialogSave(lock, "AWS Backup refused the lock");
  const [minDays, setMinDays] = useState(String(vault.lock?.minDays ?? 1));
  const [maxDays, setMaxDays] = useState(vault.lock?.maxDays ? String(vault.lock.maxDays) : "");
  const [compliance, setCompliance] = useState(false);
  const [changeable, setChangeable] = useState("3");
  return (
    <FormDialog
      title={`Lock ${vault.name}`}
      description="Vault Lock stops anyone, the root user included, from deleting a recovery point before its retention ends."
      submitLabel="Lock vault"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(
          lockSchema,
          { name: vault.name, minDays: numberOf(minDays), maxDays: numberOf(maxDays), changeableDays: compliance ? numberOf(changeable) : 0 },
          { toast: () => `Vault ${vault.name} locked`, then: onClose },
        );
      }}
    >
      <Refused problem={f.problem} title="Not locked" />
      <TextField id="lock-min" label="Minimum retention, in days" value={minDays} onChange={setMinDays} issue={f.issues.minDays} hint="A recovery point can't be deleted before it is this old." numeric />
      <TextField id="lock-max" label="Maximum retention, in days (optional)" value={maxDays} onChange={setMaxDays} issue={f.issues.maxDays} hint="Backups that would keep recovery points longer are refused." numeric />
      <Toggle
        checked={compliance}
        onChange={setCompliance}
        label="Compliance mode"
        hint="After a grace period, nobody can change or remove the lock, ever. Without it (governance mode), a user with permission can remove the lock."
      />
      {compliance ? (
        <TextField id="lock-grace" label="Grace period, in days" value={changeable} onChange={setChangeable} issue={f.issues.changeableDays} hint="At least 3. Until then the lock can still be removed." numeric />
      ) : null}
    </FormDialog>
  );
}

export function PlanDialog({ plan, onClose, onSaved }: { plan: TPlan | null; onClose: () => void; onSaved: (id: string) => void }) {
  const put = usePutPlan();
  const f = useDialogSave(put, "AWS Backup refused the plan");
  const rule = plan?.rules[0];
  const [name, setName] = useState(plan?.name ?? "");
  const [ruleName, setRuleName] = useState(rule?.name ?? "daily");
  const [vault, setVault] = useState(rule?.vault ?? "");
  const [schedule, setSchedule] = useState(rule ? (rule.schedule ?? "") : "cron(0 5 * * ? *)");
  const [startWindow, setStartWindow] = useState(String(rule?.startWindowMinutes ?? 60));
  const [completionWindow, setCompletionWindow] = useState(String(rule?.completionWindowMinutes ?? 10080));
  const [cold, setCold] = useState(rule?.coldAfterDays ? String(rule.coldAfterDays) : "");
  const [expire, setExpire] = useState(rule?.deleteAfterDays ? String(rule.deleteAfterDays) : "");
  return (
    <FormDialog
      title={plan ? `Edit ${plan.name}` : "Create backup plan"}
      description="A plan backs up the resources assigned to it on a schedule, and moves and deletes their recovery points as its rule says. One rule here; the API allows more."
      submitLabel={plan ? "Save" : "Create plan"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(
          planSchema,
          {
            id: plan?.id ?? "",
            name,
            ruleName,
            vault,
            schedule,
            startWindowMinutes: numberOf(startWindow),
            completionWindowMinutes: numberOf(completionWindow),
            coldAfterDays: numberOf(cold),
            deleteAfterDays: numberOf(expire),
          },
          { toast: () => (plan ? `Plan ${name.trim()} saved` : `Plan ${name.trim()} created`), then: (r) => (onSaved(r.id), onClose()) },
        );
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      <TextField id="plan-name" label="Plan name" value={name} onChange={setName} issue={f.issues.name} />
      <TextField id="plan-rule" label="Rule name" value={ruleName} onChange={setRuleName} issue={f.issues.ruleName} />
      <VaultSelect value={vault} onChange={setVault} issue={f.issues.vault} hint="Where the rule keeps its recovery points." />
      <TextField
        id="plan-schedule"
        label="Schedule (optional)"
        value={schedule}
        onChange={setSchedule}
        issue={f.issues.schedule}
        hint="A cron expression in UTC: cron(0 5 * * ? *) is every day at 05:00. Empty for on demand only. The emulator never runs schedules."
        mono
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="plan-start" label="Start within, in minutes" value={startWindow} onChange={setStartWindow} issue={f.issues.startWindowMinutes} numeric />
        <TextField id="plan-complete" label="Complete within, in minutes" value={completionWindow} onChange={setCompletionWindow} issue={f.issues.completionWindowMinutes} numeric />
        <TextField id="plan-cold" label="Move to cold storage after, in days" value={cold} onChange={setCold} issue={f.issues.coldAfterDays} hint="Empty for never." numeric />
        <TextField id="plan-expire" label="Delete after, in days" value={expire} onChange={setExpire} issue={f.issues.deleteAfterDays} hint="At least 90 days after cold storage. Empty for never." numeric />
      </div>
    </FormDialog>
  );
}

export function SelectionDialog({ planId, onClose }: { planId: string; onClose: () => void }) {
  const put = usePutSelection();
  const f = useDialogSave(put, "AWS Backup refused the resource assignment");
  const resources = useResources();
  const [name, setName] = useState("");
  const [roleArn, setRoleArn] = useState("");
  const [byTag, setByTag] = useState(true);
  const [tagKey, setTagKey] = useState("backup");
  const [tagValue, setTagValue] = useState("daily");
  const [picked, setPicked] = useState<string[]>([]);
  const list = resources.data?.resources ?? [];
  return (
    <FormDialog
      title="Assign resources"
      description="The plan backs up the resources this assignment picks: by tag (new resources with the tag are picked too) or by ARN."
      submitLabel="Assign resources"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(
          selectionSchema,
          { planId, name, roleArn, tagKey: byTag ? tagKey : "", tagValue: byTag ? tagValue : "", resources: byTag ? [] : picked },
          { toast: () => `Resources assigned`, then: onClose },
        );
      }}
    >
      <Refused problem={f.problem ?? f.issues.resources ?? null} title="Not assigned" />
      <TextField id="sel-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      <RoleSelect value={roleArn} onChange={setRoleArn} issue={f.issues.roleArn} hint={`The plan's backups run as this role: it needs ${BACKUP_POLICY}.`} />
      <Toggle checked={byTag} onChange={setByTag} label="Pick by tag" hint="Otherwise, pick resources one by one." />
      {byTag ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="sel-key" label="Tag key" value={tagKey} onChange={setTagKey} issue={f.issues.tagKey} mono />
          <TextField id="sel-value" label="Tag value" value={tagValue} onChange={setTagValue} issue={f.issues.tagValue} mono />
        </div>
      ) : (
        <Field>
          <FieldLabel>Resources</FieldLabel>
          {list.length ? (
            <div role="group" aria-label="Resources to back up" className="flex flex-col gap-1.5">
              {list.map((r) => (
                <Toggle key={r.arn} checked={picked.includes(r.arn)} onChange={(on) => setPicked(on ? [...picked, r.arn] : picked.filter((a) => a !== r.arn))} label={`${r.name} (${r.type})`} />
              ))}
            </div>
          ) : (
            <p className="text-sm">No resources yet.</p>
          )}
          <FieldError errors={err(f.issues.tagKey)} />
        </Field>
      )}
    </FormDialog>
  );
}
