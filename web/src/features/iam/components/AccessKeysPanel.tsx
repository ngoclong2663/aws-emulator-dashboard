"use client";

import { useState } from "react";
import { toast } from "sonner";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { ApiClientError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

import { useCreateAccessKey, useDeleteAccessKey, useUpdateAccessKey } from "../hooks/use-iam-mutations";
import type { TAccessKey, TNewAccessKey } from "../types";

const err = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

/** Access keys: create (the secret is shown once), activate / deactivate, delete. */
export function AccessKeysPanel({ user, keys, readOnly }: { user: string; keys: TAccessKey[]; readOnly?: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [created, setCreated] = useState<TNewAccessKey | null>(null);
  const createKey = useCreateAccessKey(user);
  const updateKey = useUpdateAccessKey(user);
  const deleteKey = useDeleteAccessKey(user);
  const current = keys.find((k) => k.id === selected) ?? null;

  const onCreate = async () => {
    try {
      setCreated(await createKey.mutateAsync());
    } catch (e) {
      toast.error(err(e, "The key could not be created"));
    }
  };
  const onToggle = async () => {
    if (!current) return;
    try {
      await updateKey.mutateAsync({ keyId: current.id, status: current.status === "Active" ? "Inactive" : "Active" });
    } catch (e) {
      toast.error(err(e, "The key could not be updated"));
    }
  };
  const onDelete = async () => {
    if (!current) return;
    try {
      await deleteKey.mutateAsync(current.id);
      setSelected(null);
      toast.success("Access key deleted");
    } catch (e) {
      toast.error(err(e, "The key could not be deleted"));
    }
  };

  const snippet = created
    ? `export AWS_ACCESS_KEY_ID=${created.id}\nexport AWS_SECRET_ACCESS_KEY=${created.secret}\nunset AWS_SESSION_TOKEN AWS_PROFILE`
    : "";

  return (
    <>
      <ConsoleContainer
        title="Access keys"
        counter={`(${keys.length})`}
        description={readOnly ? "The emulator user's keys are written by the emulator to ~/.aws/emulator/<port>/." : "Use a user's own key to test what its policies allow. A user can have two keys."}
        actions={
          readOnly ? undefined : (
            <>
              <ConsoleButton disabled={!current || updateKey.isPending} onClick={onToggle}>
                {current?.status === "Inactive" ? "Activate" : "Deactivate"}
              </ConsoleButton>
              <ConsoleButton disabled={!current || deleteKey.isPending} onClick={onDelete}>
                Delete
              </ConsoleButton>
              <ConsoleButton variant="primary" disabled={keys.length >= 2 || createKey.isPending} onClick={onCreate}>
                {createKey.isPending ? "Creating…" : "Create access key"}
              </ConsoleButton>
            </>
          )
        }
      >
        {keys.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground">No access keys.</p>
        ) : (
          <Table>
            <TableHeader className="[&_tr]:border-border">
              <TableRow className="hover:bg-transparent">
                <DataHead className="w-10">
                  <span className="sr-only">Select</span>
                </DataHead>
                <DataHead>Access key ID</DataHead>
                <DataHead>Status</DataHead>
                <DataHead>Created</DataHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((k) => (
                <DataRow key={k.id} data-state={k.id === selected ? "selected" : undefined}>
                  <TableCell>
                    <input type="radio" name="access-key" checked={k.id === selected} onChange={() => setSelected(k.id)} disabled={readOnly} aria-label={`Select ${k.id}`} className="size-4 accent-primary" />
                  </TableCell>
                  <TableCell className="font-mono text-[13px]">{k.id}</TableCell>
                  <TableCell>{k.status === "Active" ? <StatusIndicator type="success">Active</StatusIndicator> : <StatusIndicator type="stopped">Inactive</StatusIndicator>}</TableCell>
                  <TableCell className="num text-interactive">{formatDateTime(k.createdAt) ?? "-"}</TableCell>
                </DataRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ConsoleContainer>

      <Dialog open={created !== null} onOpenChange={(open) => !open && setCreated(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Access key created</DialogTitle>
            <DialogDescription>For {created?.userName}. Requests signed with this key are checked against the user&apos;s policies.</DialogDescription>
          </DialogHeader>
          <ConsoleAlert type="warning" title="This is the only time the secret is shown">
            Copy it now. You can create a new key later, but you can&apos;t see this secret again.
          </ConsoleAlert>
          {created ? (
            <div className="flex flex-col gap-3">
              <div>
                <p className="font-bold text-interactive">Access key ID</p>
                <CopyText value={created.id} label="access key ID" />
              </div>
              <div>
                <p className="font-bold text-interactive">Secret access key</p>
                <CopyText value={created.secret} label="secret access key" />
              </div>
              <div>
                <p className="font-bold text-interactive">Use it in a shell</p>
                <pre className="overflow-x-auto rounded-lg bg-raised px-3 py-2 font-mono text-xs leading-5">{snippet}</pre>
              </div>
            </div>
          ) : null}
          <DialogFooter className="bg-transparent">
            <ConsoleButton variant="primary" onClick={() => setCreated(null)}>
              Done
            </ConsoleButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
