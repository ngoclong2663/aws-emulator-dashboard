"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { TextFilter } from "@/components/console/TextFilter";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { ApiClientError } from "@/lib/api-client";
import { pluralize } from "@/lib/format";

import type { TEntityKind } from "../api/iam-api";
import { useAttachPolicies } from "../hooks/use-iam-mutations";
import { usePolicies } from "../hooks/use-iam-queries";

type AttachPoliciesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: TEntityKind;
  name: string;
  alreadyAttached: string[];
};

const MAX_ROWS = 100;

/** "Add permissions": customer managed policies first, then the 262 AWS managed ones, filtered by name. */
export function AttachPoliciesDialog({ open, onOpenChange, kind, name, alreadyAttached }: AttachPoliciesDialogProps) {
  const local = usePolicies("local", open);
  const aws = usePolicies("aws", open);
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const mutation = useAttachPolicies(kind, name);

  const rows = useMemo(() => {
    const all = [...(local.data?.policies ?? []), ...(aws.data?.policies ?? [])].filter((p) => !alreadyAttached.includes(p.arn));
    const needle = filter.trim().toLowerCase();
    return needle ? all.filter((p) => p.name.toLowerCase().includes(needle)) : all;
  }, [local.data, aws.data, alreadyAttached, filter]);

  const close = (next: boolean) => {
    if (!next) {
      setPicked([]);
      setFilter("");
    }
    onOpenChange(next);
  };

  const attach = async () => {
    try {
      await mutation.mutateAsync(picked);
      toast.success(`Attached ${pluralize(picked.length, "policy", "policies")} to ${name}`);
      close(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Attach failed");
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Add permissions</DialogTitle>
          <DialogDescription>Attach managed policies to {name}. Up to 20 at a time.</DialogDescription>
        </DialogHeader>
        <TextFilter value={filter} onChange={setFilter} placeholder="Find policies by name" countText={pluralize(rows.length, "match", "matches")} />
        <div className="max-h-96 overflow-y-auto">
          {local.isPending || aws.isPending ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <Table>
              <TableHeader className="[&_tr]:border-border">
                <TableRow className="hover:bg-transparent">
                  <DataHead className="w-10">
                    <span className="sr-only">Select</span>
                  </DataHead>
                  <DataHead>Policy name</DataHead>
                  <DataHead>Type</DataHead>
                  <DataHead numeric>Attached entities</DataHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(0, MAX_ROWS).map((p) => {
                  const on = picked.includes(p.arn);
                  return (
                    <DataRow key={p.arn} data-state={on ? "selected" : undefined}>
                      <TableCell>
                        <Checkbox
                          checked={on}
                          disabled={!on && picked.length >= 20}
                          onCheckedChange={() => setPicked((cur) => (on ? cur.filter((a) => a !== p.arn) : [...cur, p.arn]))}
                          aria-label={`Select ${p.name}`}
                        />
                      </TableCell>
                      <TableCell className="font-bold">{p.name}</TableCell>
                      <TableCell className="text-interactive">{p.awsManaged ? "AWS managed" : "Customer managed"}</TableCell>
                      <TableCell className="num text-right">{p.attachmentCount}</TableCell>
                    </DataRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {rows.length > MAX_ROWS ? <p className="pt-2 text-xs text-counter">Showing the first {MAX_ROWS}. Filter by name to find others.</p> : null}
        </div>
        <DialogFooter className="bg-transparent">
          <ConsoleButton variant="link" onClick={() => close(false)}>
            Cancel
          </ConsoleButton>
          <ConsoleButton variant="primary" disabled={picked.length === 0 || mutation.isPending} onClick={attach}>
            {mutation.isPending ? "Attaching…" : `Add ${pluralize(picked.length, "policy", "policies")}`}
          </ConsoleButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
