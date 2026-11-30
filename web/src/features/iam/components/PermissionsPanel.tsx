"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RowAction } from "@/components/console/SimpleTable";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { ApiClientError } from "@/lib/api-client";

import { deleteInlineApi, putInlineApi, type TEntityKind } from "../api/iam-api";
import { useDetachPolicy, useIamMutation } from "../hooks/use-iam-mutations";
import type { TAttachedPolicy, TInlinePolicy } from "../types";
import { AttachPoliciesDialog } from "./AttachPoliciesDialog";
import { JsonBlock } from "./JsonBlock";
import { PolicyEditorDialog } from "./PolicyEditorDialog";

type PermissionsPanelProps = {
  kind: TEntityKind;
  name: string;
  attached: TAttachedPolicy[];
  inline: TInlinePolicy[];
  readOnly?: boolean;
};

export const policyHref = (arn: string) => `/iam/policies/view?arn=${encodeURIComponent(arn)}`;

/** "Permissions policies": attached managed policies (select, Remove, Add permissions) and inline policies. */
export function PermissionsPanel({ kind, name, attached, inline, readOnly }: PermissionsPanelProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const detach = useDetachPolicy(kind, name);
  const [editing, setEditing] = useState<TInlinePolicy | "new" | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const save = useIamMutation((body: { name: string; document: string }) => putInlineApi(kind, name, body));
  const drop = useIamMutation((policy: string) => deleteInlineApi(kind, name, policy));
  const current = attached.find((p) => p.arn === selected) ?? null;

  const remove = async () => {
    if (!current) return;
    try {
      await detach.mutateAsync(current.arn);
      toast.success(`Removed ${current.name} from ${name}`);
      setSelected(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Remove failed");
    }
  };

  return (
    <>
      <ConsoleContainer
        title="Permissions policies"
        counter={`(${attached.length + inline.length})`}
        description="Managed policies attached here, and inline policies embedded in this identity."
        actions={
          readOnly ? undefined : (
            <>
              <ConsoleButton disabled={!current || detach.isPending} onClick={remove}>
                {detach.isPending ? "Removing…" : "Remove"}
              </ConsoleButton>
              <ConsoleButton onClick={() => setEditing("new")}>Create inline policy</ConsoleButton>
              <ConsoleButton variant="primary" onClick={() => setAttachOpen(true)}>
                Add permissions
              </ConsoleButton>
            </>
          )
        }
      >
        {attached.length === 0 && inline.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground">No policies. Requests signed by this identity are denied unless a resource policy allows them.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {attached.length > 0 ? (
              <Table>
                <TableHeader className="[&_tr]:border-border">
                  <TableRow className="hover:bg-transparent">
                    <DataHead className="w-10">
                      <span className="sr-only">Select</span>
                    </DataHead>
                    <DataHead>Policy name</DataHead>
                    <DataHead>Type</DataHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {attached.map((p) => (
                    <DataRow key={p.arn} data-state={p.arn === selected ? "selected" : undefined}>
                      <TableCell>
                        <input
                          type="radio"
                          name={`${kind}-policy`}
                          checked={p.arn === selected}
                          onChange={() => setSelected(p.arn)}
                          disabled={readOnly}
                          aria-label={`Select ${p.name}`}
                          className="size-4 accent-primary"
                        />
                      </TableCell>
                      <TableCell>
                        <Link href={policyHref(p.arn)} className="font-bold text-link hover:text-link-hover hover:underline">
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-interactive">{p.arn.startsWith("arn:aws:iam::aws:") ? "AWS managed" : "Customer managed"}</TableCell>
                    </DataRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
            {inline.map((p) => (
              <div key={p.name} className="flex flex-col gap-1.5">
                <p className="flex flex-wrap items-center gap-x-4 font-bold">
                  <span>
                    {p.name} <span className="font-normal text-counter">(inline)</span>
                  </span>
                  {readOnly ? null : (
                    <>
                      <RowAction label={`Edit inline policy ${p.name}`} onClick={() => setEditing(p)}>
                        Edit
                      </RowAction>
                      <RowAction label={`Delete inline policy ${p.name}`} onClick={() => setDeleting(p.name)}>
                        Delete
                      </RowAction>
                    </>
                  )}
                </p>
                <JsonBlock text={p.document} label={`Inline policy ${p.name}`} />
              </div>
            ))}
          </div>
        )}
      </ConsoleContainer>
      {editing ? (
        <PolicyEditorDialog
          title={editing === "new" ? "Create inline policy" : "Edit inline policy"}
          description={`Embedded in ${name}, and deleted with it.`}
          submitLabel="Save policy"
          name={editing === "new" ? { value: "", locked: false } : { value: editing.name, locked: true }}
          document={editing === "new" ? undefined : editing.document}
          onSave={async (body) => {
            await save.mutateAsync(body);
            toast.success(`Saved inline policy ${body.name}`);
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <ConfirmDeleteDialog
        key={deleting}
        open={deleting !== null}
        title="Delete inline policy"
        description={<>Deletes {deleting} from {name}. There is no undo.</>}
        confirmText={deleting ?? ""}
        pending={drop.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={async () => {
          try {
            await drop.mutateAsync(deleting ?? "");
            toast.success(`Deleted inline policy ${deleting}`);
            setDeleting(null);
          } catch (err) {
            toast.error(err instanceof ApiClientError ? err.message : "The policy could not be deleted");
          }
        }}
      />
      <AttachPoliciesDialog open={attachOpen} onOpenChange={setAttachOpen} kind={kind} name={name} alreadyAttached={attached.map((p) => p.arn)} />
    </>
  );
}
