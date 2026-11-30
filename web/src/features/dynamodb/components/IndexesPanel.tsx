"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorField, errorMessage } from "@/lib/form-errors";

import { createIndexApi, deleteIndexApi } from "../api/dynamodb-api";
import { useTableMutation } from "../hooks/use-table";
import { KEY_TYPE_LABEL } from "../lib/attribute-values";
import { createIndexSchema, type TCreateIndexBody } from "../schemas/dynamodb-schemas";
import type { TKeyAttribute, TKeyType, TTableDetails } from "../types";
import { TableStatus } from "./TableStatus";

const keyText = (attr: TKeyAttribute | null) => (attr ? `${attr.name} (${KEY_TYPE_LABEL[attr.type]})` : "-");
const TYPES = (Object.keys(KEY_TYPE_LABEL) as TKeyType[]).map((value) => ({ value, label: KEY_TYPE_LABEL[value] }));

function KeyFields({ id, label, optional, error, value, onChange }: { id: string; label: string; optional?: boolean; error?: string; value: TKeyAttribute; onChange: (key: TKeyAttribute) => void }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-x-3 gap-y-2">
      <Field data-invalid={Boolean(error)}>
        <FieldLabel htmlFor={id}>
          {label} {optional ? <span className="font-normal text-counter">- optional</span> : null}
        </FieldLabel>
        <Input id={id} autoComplete="off" spellCheck={false} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
      </Field>
      <div className="flex items-end">
        <ConsoleSelect label={`${label} type`} value={value.type} options={TYPES} onChange={(type) => onChange({ ...value, type })} />
      </div>
      {error ? <FieldError className="col-span-2">{error}</FieldError> : null}
    </div>
  );
}

function CreateIndexDialog({ table, onClose }: { table: string; onClose: () => void }) {
  const [name, setName] = useState("");
  const [partitionKey, setPartitionKey] = useState<TKeyAttribute>({ name: "", type: "S" });
  const [sortKey, setSortKey] = useState<TKeyAttribute>({ name: "", type: "S" });
  const [projection, setProjection] = useState<TCreateIndexBody["projection"]>("ALL");
  const [errors, setErrors] = useState<Partial<Record<"name" | "partitionKey" | "sortKey" | "form", string>>>({});
  const create = useTableMutation(table, (body: TCreateIndexBody) => createIndexApi(table, body));
  const submit = async () => {
    const parsed = createIndexSchema.safeParse({ name, partitionKey, sortKey: sortKey.name.trim() ? sortKey : null, projection });
    if (!parsed.success) {
      const issue = (field: string) => parsed.error.issues.find((i) => i.path[0] === field)?.message;
      return setErrors({ name: issue("name"), partitionKey: issue("partitionKey"), sortKey: issue("sortKey") });
    }
    setErrors({});
    try {
      await create.mutateAsync(parsed.data);
      toast.success(`Creating index ${parsed.data.name}`);
      onClose();
    } catch (err) {
      const field = errorField(err)?.split(".")[0];
      const key = field === "name" || field === "partitionKey" || field === "sortKey" ? field : "form";
      setErrors({ [key]: errorMessage(err, "The index could not be created") });
    }
  };
  return (
    <FormDialog
      title="Create index"
      description="A global secondary index: query the table by other attributes."
      submitLabel="Create index"
      pending={create.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="index-name">Index name</FieldLabel>
        <Input id="index-name" autoComplete="off" spellCheck={false} placeholder="by-customer" value={name} onChange={(e) => setName(e.target.value)} />
        {errors.name ? <FieldError>{errors.name}</FieldError> : null}
      </Field>
      <KeyFields id="index-pk" label="Partition key" error={errors.partitionKey} value={partitionKey} onChange={setPartitionKey} />
      <KeyFields id="index-sk" label="Sort key" optional error={errors.sortKey} value={sortKey} onChange={setSortKey} />
      <RadioRow
        label="Projected attributes"
        value={projection}
        onChange={setProjection}
        options={[
          { value: "ALL", label: "All", hint: "Every attribute" },
          { value: "KEYS_ONLY", label: "Keys only", hint: "Table and index keys" },
        ]}
      />
      <FieldDescription>Only items that have the index&apos;s keys appear in it. One index builds at a time.</FieldDescription>
      {errors.form ? <FieldError>{errors.form}</FieldError> : null}
    </FormDialog>
  );
}

export function IndexesPanel({ details }: { details: TTableDetails }) {
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const del = useTableMutation(details.name, (name: string) => deleteIndexApi(details.name, name));
  const busy = details.status !== "ACTIVE" || details.indexes.some((i) => i.status !== null && i.status !== "ACTIVE");
  return (
    <ConsoleContainer
      title="Indexes"
      counter={`(${details.indexes.length})`}
      actions={
        <ConsoleButton disabled={busy} onClick={() => setCreating(true)}>
          Create index
        </ConsoleButton>
      }
    >
      <SimpleTable
        rows={details.indexes}
        keyOf={(i) => i.name}
        empty="No secondary indexes."
        columns={[
          { header: "Name", cell: (i) => <span className="font-bold">{i.name}</span> },
          { header: "Type", cell: (i) => (i.kind === "GSI" ? "Global" : "Local") },
          { header: "Status", cell: (i) => (i.status ? <TableStatus status={i.status} /> : "-") },
          { header: "Partition key", cell: (i) => keyText(i.partitionKey) },
          { header: "Sort key", cell: (i) => keyText(i.sortKey) },
          { header: "Projected attributes", cell: (i) => i.projection.replace("_", " ").toLowerCase() },
          {
            header: "Actions",
            // Local indexes are fixed when the table is created.
            cell: (i) =>
              i.kind === "GSI" ? (
                <span className="flex justify-end">
                  <RowAction label={`Delete index ${i.name}`} disabled={busy} onClick={() => setDeleting(i.name)}>
                    Delete
                  </RowAction>
                </span>
              ) : null,
          },
        ]}
      />
      {creating ? <CreateIndexDialog table={details.name} onClose={() => setCreating(false)} /> : null}
      <ConfirmDeleteDialog
        key={deleting}
        open={deleting !== null}
        title="Delete index"
        description={<>Deletes index {deleting}. The table&apos;s items stay.</>}
        confirmText={deleting ?? ""}
        pending={del.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={async () => {
          try {
            await del.mutateAsync(deleting ?? "");
            toast.success(`Deleting index ${deleting}`);
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err, "The index could not be deleted"));
          }
        }}
      />
    </ConsoleContainer>
  );
}
