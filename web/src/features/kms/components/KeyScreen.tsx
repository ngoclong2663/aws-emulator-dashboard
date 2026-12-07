"use client";

import { useState } from "react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { FormDialog } from "@/components/console/FormDialog";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { prettyJson } from "@/features/events/lib/targets";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { useKey, useKeyActions } from "../hooks/use-kms";
import { canEncrypt, keyName, usageText } from "../lib/kms";
import type { TGrant, TKeyDetails, TRotation } from "../types";
import { CryptoPanel } from "./CryptoPanel";
import { KmsNotice, ROOT, StateText } from "./parts";
import { UsedByPanel } from "./UsedByPanel";

type TActions = ReturnType<typeof useKeyActions>;

function RotationDialog({ k, actions, onClose }: { k: TKeyDetails; actions: TActions; onClose: () => void }) {
  const [enabled, setEnabled] = useState(k.rotation ?? false);
  const [days, setDays] = useState(String(k.rotationPeriodDays ?? 365));
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      title="Automatic rotation"
      description={keyName(k)}
      submitLabel="Save"
      pending={actions.setRotation.isPending}
      onSubmit={(e) => {
        e.preventDefault();
        actions.setRotation.mutate({ id: k.id, enabled, periodDays: enabled ? Number(days) : undefined }, { onSuccess: onClose, onError: (err) => setProblem(errorMessage(err, "Rotation could not be changed")) });
      }}
      onClose={onClose}
    >
      <Field orientation="horizontal">
        <Switch id="rotation-on" checked={enabled} onCheckedChange={setEnabled} />
        <FieldLabel htmlFor="rotation-on">Rotate the key material automatically</FieldLabel>
      </Field>
      {enabled ? (
        <Field>
          <FieldLabel htmlFor="rotation-days">Every (days)</FieldLabel>
          <Input id="rotation-days" type="number" min={90} max={2560} value={days} onChange={(e) => setDays(e.target.value)} />
          <FieldDescription>90 to 2,560 days. What older material encrypted still decrypts. On AWS the first and second rotations each add $1 a month.</FieldDescription>
        </Field>
      ) : null}
      {problem ? (
        <ConsoleAlert type="error" title="KMS refused">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}

function DeletionDialog({ k, actions, onClose }: { k: TKeyDetails; actions: TActions; onClose: () => void }) {
  const [days, setDays] = useState("7");
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const name = keyName(k);
  return (
    <FormDialog
      title="Schedule key deletion"
      description="KMS waits before it deletes a key; until then you can cancel. Once deleted, what it encrypted can never be decrypted."
      submitLabel="Schedule deletion"
      pending={actions.scheduleDeletion.isPending}
      blocked={typed !== name}
      onSubmit={(e) => {
        e.preventDefault();
        actions.scheduleDeletion.mutate({ id: k.id, days: Number(days) }, { onSuccess: onClose, onError: (err) => setProblem(errorMessage(err, "The deletion could not be scheduled")) });
      }}
      onClose={onClose}
    >
      <Field>
        <FieldLabel htmlFor="deletion-days">Waiting period (days)</FieldLabel>
        <Input id="deletion-days" type="number" min={7} max={30} value={days} onChange={(e) => setDays(e.target.value)} />
        <FieldDescription>7 to 30 days. Meanwhile the key can&apos;t be used.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="deletion-confirm">
          To confirm, enter <span className="font-mono">{name}</span>
        </FieldLabel>
        <Input id="deletion-confirm" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      {problem ? (
        <ConsoleAlert type="error" title="KMS refused">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}

function DisableDialog({ k, actions, onClose, onShowUsers }: { k: TKeyDetails; actions: TActions; onClose: () => void; onShowUsers: () => void }) {
  return (
    <FormDialog
      title="Disable key"
      description="Every service that uses it stops reading and writing that data until you enable it again: queues refuse messages, tables refuse writes, secrets refuse their value."
      submitLabel="Disable key"
      pending={actions.setState.isPending}
      onSubmit={(e) => {
        e.preventDefault();
        actions.setState.mutate({ id: k.id, enabled: false }, { onSuccess: onClose });
      }}
      onClose={onClose}
    >
      <p>
        <ConsoleButton
          type="button"
          variant="link"
          className="h-auto px-0 py-0 underline underline-offset-4"
          onClick={() => {
            onShowUsers();
            onClose();
          }}
        >
          See what uses {keyName(k)} first
        </ConsoleButton>
      </p>
    </FormDialog>
  );
}

function RotationPanel({ k, actions, onEdit }: { k: TKeyDetails; actions: TActions; onEdit: () => void }) {
  const customer = k.manager === "CUSTOMER";
  return (
    <ConsoleContainer
      title="Key rotation"
      description="New key material on a schedule or on demand. The key's ID, ARN and aliases stay the same."
      actions={
        customer && k.rotation !== null ? (
          <div className="flex gap-2">
            <ConsoleButton onClick={onEdit}>Edit</ConsoleButton>
            <ConsoleButton disabled={actions.rotateNow.isPending || k.state !== "Enabled"} onClick={() => actions.rotateNow.mutate(k.id)}>
              {actions.rotateNow.isPending ? "Rotating…" : "Rotate now"}
            </ConsoleButton>
          </div>
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        {k.rotation === null ? (
          <p className="text-muted-foreground">Rotation applies to symmetric encryption keys with material from KMS, while they are enabled or disabled.</p>
        ) : (
          <KeyValueGrid
            items={[
              { label: "Automatic rotation", value: k.rotation ? `On, every ${k.rotationPeriodDays ?? 365} days` : "Off" },
              { label: "Next rotation", value: <span className="num">{k.nextRotation ? formatDateTime(k.nextRotation) : "-"}</span> },
            ]}
          />
        )}
        {actions.rotateNow.isError ? <p className="text-negative">{actions.rotateNow.error.message}</p> : null}
        <SimpleTable<TRotation>
          rows={k.rotations}
          keyOf={(r) => r.materialId}
          empty="Never rotated."
          columns={[
            { header: "Rotated", cell: (r) => <span className="num">{formatDateTime(r.date) ?? "-"}</span> },
            { header: "How", cell: (r) => (r.type === "ON_DEMAND" ? "On demand" : r.type === "AUTOMATIC" ? "Automatic" : r.type) },
            { header: "Material", cell: (r) => <StatusIndicator type={r.state === "CURRENT" ? "success" : "stopped"}>{r.state === "CURRENT" ? "Current" : "Previous: still decrypts"}</StatusIndicator> },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

export function KeyScreen({ id }: { id: string }) {
  const query = useKey(id);
  const actions = useKeyActions(id);
  const [dialog, setDialog] = useState<"rotation" | "deletion" | "disable" | null>(null);
  const [showUsers, setShowUsers] = useState(false);
  const k = query.data;
  const customer = k?.manager === "CUSTOMER";
  const pending = k?.state === "PendingDeletion";
  const stateError = actions.setState.error ?? actions.cancelDeletion.error;
  return (
    <DetailPage
      root={ROOT}
      section={k?.manager === "AWS" ? "AWS managed keys" : "Customer managed keys"}
      sectionHref={k?.manager === "AWS" ? "/kms?managed=aws" : "/kms"}
      name={k ? keyName(k) : id || "Key"}
      noun="key"
      missingCode="KEY_NOT_FOUND"
      notice={<KmsNotice />}
      query={query}
      actions={
        k && customer ? (
          <div className="flex flex-wrap gap-2">
            {pending ? (
              <ConsoleButton disabled={actions.cancelDeletion.isPending} onClick={() => actions.cancelDeletion.mutate(k.id)}>
                Cancel key deletion
              </ConsoleButton>
            ) : (
              <>
                {k.state === "Enabled" ? <ConsoleButton onClick={() => setDialog("disable")}>Disable</ConsoleButton> : null}
                {k.state === "Disabled" ? (
                  <ConsoleButton disabled={actions.setState.isPending} onClick={() => actions.setState.mutate({ id: k.id, enabled: true })}>
                    Enable
                  </ConsoleButton>
                ) : null}
                <ConsoleButton onClick={() => setDialog("deletion")}>Schedule key deletion</ConsoleButton>
              </>
            )}
          </div>
        ) : null
      }
    >
      {k ? (
        <>
          {pending ? (
            <ConsoleAlert type="warning" title={`Deleted on ${formatDateTime(k.deletionDate) ?? "its deletion date"}`}>
              Until then it can&apos;t be used, and you can cancel. A cancelled key comes back disabled: enable it to use it again.
            </ConsoleAlert>
          ) : k.state === "Disabled" ? (
            <ConsoleAlert type="warning" title="This key is disabled">
              What it encrypted can&apos;t be read until it is enabled again.
            </ConsoleAlert>
          ) : null}
          {stateError ? (
            <ConsoleAlert type="error" title="KMS refused">
              {stateError.message}
            </ConsoleAlert>
          ) : null}
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Status", value: <StateText state={k.state} /> },
                { label: "Aliases", value: k.aliases.length ? k.aliases.join(", ") : "None" },
                { label: "Description", value: k.description || "-" },
                { label: "Managed by", value: customer ? "You (customer managed)" : "AWS" },
                { label: "Key type", value: k.spec === "SYMMETRIC_DEFAULT" ? "Symmetric (AES-256)" : k.spec },
                { label: "Usage", value: usageText(k.usage) },
                { label: "Key material from", value: k.origin === "AWS_KMS" ? "KMS" : k.origin === "EXTERNAL" ? "Imported" : k.origin },
                { label: "Regions", value: k.multiRegion ? "Multi-Region" : "This Region only" },
                { label: "Created", value: <span className="num">{formatDateTime(k.createdAt) ?? "-"}</span> },
                { label: "Key ID", value: <CopyText value={k.id} label="key ID" /> },
                { label: "ARN", value: <CopyText value={k.arn} label="key ARN" /> },
              ]}
            />
          </ConsoleContainer>
          {canEncrypt(k) ? <CryptoPanel keyId={k.id} usable={k.state === "Enabled"} /> : null}
          <UsedByPanel id={k.id} open={showUsers} onOpen={() => setShowUsers(true)} />
          <RotationPanel k={k} actions={actions} onEdit={() => setDialog("rotation")} />
          {k.policy ? (
            <ConsoleContainer title="Key policy" description="Who may use and manage the key. A statement for the account root lets IAM policies decide; a service that writes for you needs its own statement.">
              <JsonBlock text={prettyJson(k.policy)} label="Key policy" />
            </ConsoleContainer>
          ) : null}
          <ConsoleContainer title="Grants" counter={`(${k.grants.length})`} description="Permissions given to a principal outside the policy.">
            <SimpleTable<TGrant>
              rows={k.grants}
              keyOf={(g) => g.id}
              empty="No grants."
              columns={[
                { header: "Grantee", cell: (g) => <span className="break-all">{g.grantee}</span> },
                { header: "Operations", cell: (g) => g.operations.join(", ") },
                { header: "Name", cell: (g) => g.name || "-" },
              ]}
            />
          </ConsoleContainer>
          <PairsPanel title="Tags" pairs={k.tags} empty="No tags." />
          {dialog === "rotation" ? <RotationDialog k={k} actions={actions} onClose={() => setDialog(null)} /> : null}
          {dialog === "deletion" ? <DeletionDialog k={k} actions={actions} onClose={() => setDialog(null)} /> : null}
          {dialog === "disable" ? <DisableDialog k={k} actions={actions} onClose={() => setDialog(null)} onShowUsers={() => setShowUsers(true)} /> : null}
        </>
      ) : null}
    </DetailPage>
  );
}
