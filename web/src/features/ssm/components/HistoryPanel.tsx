"use client";

import { useState } from "react";
import { toast } from "sonner";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { useHistory, useLabelVersion, useRevealValue } from "../hooks/use-parameters";
import { labelSchema } from "../schemas/ssm-schemas";

function LabelDialog({ name, version, onClose }: { name: string; version: number; onClose: () => void }) {
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mutation = useLabelVersion(name);
  const submit = async () => {
    const parsed = labelSchema.safeParse(label);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Enter a label");
    try {
      const { invalidLabels } = await mutation.mutateAsync({ version, labels: [parsed.data] });
      if (invalidLabels.length) return setError("AWS Emulator rejected this label");
      toast.success(`Label ${parsed.data} now points at version ${version}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err, "The label could not be saved"));
    }
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="flex flex-col gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Label version {version}</DialogTitle>
            <DialogDescription>A label points at one version. Reusing a label moves it here.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor="version-label">Label</FieldLabel>
            <Input id="version-label" autoComplete="off" spellCheck={false} placeholder="stable" value={label} onChange={(e) => setLabel(e.target.value)} />
            <FieldDescription>Letters, digits and . - _. Can&apos;t start with a digit, aws or ssm.</FieldDescription>
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={onClose}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save label"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One old SecureString version, decrypted on demand. */
function SecureVersion({ name, version }: { name: string; version: number }) {
  const reveal = useRevealValue(name);
  const value = reveal.data?.value;
  return (
    <span className="flex items-start gap-2">
      <span className="min-w-0 font-mono text-[13px] break-all whitespace-pre-wrap">{value ?? "••••••••"}</span>
      <button
        type="button"
        aria-label={`${value === undefined ? "Show" : "Hide"} the value of version ${version}`}
        disabled={reveal.isPending}
        onClick={async () => {
          if (value !== undefined) return reveal.reset();
          try {
            await reveal.mutateAsync(String(version));
          } catch (err) {
            toast.error(errorMessage(err, "The value could not be read"));
          }
        }}
        className="shrink-0 text-link hover:text-link-hover hover:underline"
      >
        {value === undefined ? "Show" : "Hide"}
      </button>
    </span>
  );
}

export function HistoryPanel({ name }: { name: string }) {
  const query = useHistory(name, true);
  const [labeling, setLabeling] = useState<number | null>(null);
  const versions = query.data?.versions ?? [];
  return (
    <ConsoleContainer title="History" counter={query.data ? `(${versions.length})` : undefined} description="Every save is a version. Read one with name:version or name:label.">
      {query.isError ? (
        <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load the history: {query.error.message}</p>
      ) : query.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <Table>
          <TableHeader className="[&_tr]:border-border">
            <TableRow className="hover:bg-transparent">
              <DataHead numeric>Version</DataHead>
              <DataHead className="w-[45%]">Value</DataHead>
              <DataHead>Labels</DataHead>
              <DataHead>Modified</DataHead>
              <DataHead>
                <span className="sr-only">Actions</span>
              </DataHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {versions.map((v) => (
              <DataRow key={v.version}>
                <TableCell className="num text-right align-top">{v.version}</TableCell>
                <TableCell className="max-w-0 align-top whitespace-normal">
                  {v.value === null ? (
                    <SecureVersion name={name} version={v.version} />
                  ) : (
                    <span className="block max-h-40 overflow-y-auto font-mono text-[13px] break-all whitespace-pre-wrap">{v.value}</span>
                  )}
                </TableCell>
                <TableCell className="align-top text-interactive">{v.labels.join(", ") || "-"}</TableCell>
                <TableCell className="num align-top text-interactive">{formatDateTime(v.lastModifiedAt) ?? "-"}</TableCell>
                <TableCell className="text-right align-top">
                  <ConsoleButton variant="link" className="h-auto py-0" onClick={() => setLabeling(v.version)} aria-label={`Label version ${v.version}`}>
                    Label
                  </ConsoleButton>
                </TableCell>
              </DataRow>
            ))}
          </TableBody>
        </Table>
      )}
      {labeling !== null ? <LabelDialog name={name} version={labeling} onClose={() => setLabeling(null)} /> : null}
    </ConsoleContainer>
  );
}
