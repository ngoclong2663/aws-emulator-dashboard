"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";

import { createSnapshotApi, restoreSnapshotApi } from "../api/rds-api";
import { useNetwork } from "../hooks/use-network";
import { useInstance, useOptions, useRdsMutation } from "../hooks/use-rds";
import { classOptions, sortClasses } from "../lib/classes";
import { problemOf, problemsOf, type TErrors } from "../lib/form";
import { snapshotName } from "../lib/status";
import { createSnapshotSchema, restoreSnapshotSchema } from "../schemas/rds-schemas";
import type { TSnapshot } from "../types";
import { CheckRow, NetworkFields, TextRow } from "./NetworkFields";

export function TakeSnapshotDialog({ databaseId, onClose }: { databaseId: string; onClose: () => void }) {
  const [id, setId] = useState(() => snapshotName(databaseId));
  const [error, setError] = useState<string>();
  const create = useRdsMutation(createSnapshotApi);
  const submit = async () => {
    const parsed = createSnapshotSchema.safeParse({ databaseId, id });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    try {
      await create.mutateAsync(parsed.data);
      toast.success(`Taking snapshot ${parsed.data.id}`);
      onClose();
    } catch (err) {
      setError(Object.values(problemOf(err, [], {}, "The snapshot could not be taken"))[0]);
    }
  };
  return (
    <FormDialog
      title="Take snapshot"
      description={`A copy of ${databaseId}, kept until you delete it.`}
      submitLabel="Take snapshot"
      pending={create.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextRow
        id="snapshot-id"
        label="Snapshot identifier"
        error={error}
        value={id}
        onChange={(next) => {
          setId(next);
          setError(undefined);
        }}
      />
    </FormDialog>
  );
}

const FIELDS = ["id", "instanceClass", "subnetGroup", "securityGroupIds"] as const;
type TRestoreProps = { snapshot: TSnapshot; onClose: () => void; onRestored: (id: string) => void };

/** Starts from the source database's class and subnet group, while it still exists. */
export function RestoreDialog({ sourceExists, ...props }: TRestoreProps & { sourceExists: boolean }) {
  const source = useInstance(props.snapshot.sourceId, sourceExists);
  if (sourceExists && source.isPending) {
    return (
      <FormDialog title="Restore snapshot" submitLabel="Restore" pending={false} blocked onClose={props.onClose} onSubmit={(e) => e.preventDefault()}>
        <Skeleton className="h-64 w-full" />
      </FormDialog>
    );
  }
  return <RestoreForm {...props} sourceClass={source.data?.instanceClass ?? ""} sourceGroup={source.data?.subnetGroup ?? ""} />;
}

function RestoreForm({ snapshot, sourceClass, sourceGroup, onClose, onRestored }: TRestoreProps & { sourceClass: string; sourceGroup: string }) {
  const [id, setId] = useState("");
  const [picked, setPicked] = useState(sourceClass);
  const [deletionProtection, setProtection] = useState(false);
  const [errors, setErrors] = useState<TErrors<(typeof FIELDS)[number]>>({});
  const network = useNetwork(sourceGroup);
  const options = useOptions(snapshot.engine, snapshot.engineVersion);
  const restore = useRdsMutation(restoreSnapshotApi);
  const classes = sortClasses(options.data?.classes ?? []);
  const instanceClass = picked || (classes.includes("db.t3.micro") ? "db.t3.micro" : (classes[0] ?? ""));

  const submit = async () => {
    const parsed = restoreSnapshotSchema.safeParse({ snapshotId: snapshot.id, id, instanceClass, deletionProtection, ...network.body });
    if (!parsed.success) return setErrors(problemsOf(parsed.error, FIELDS));
    setErrors({});
    try {
      const made = await restore.mutateAsync(parsed.data);
      toast.success(`Restoring ${snapshot.id} into ${made.id}`);
      onRestored(made.id);
    } catch (err) {
      setErrors(problemOf(err, FIELDS, { DATABASE_ALREADY_EXISTS: "id" }, "The snapshot could not be restored"));
    }
  };

  return (
    <FormDialog
      title="Restore snapshot"
      description={`Makes a new database from ${snapshot.id}, with a password of its own in Secrets Manager.`}
      submitLabel="Restore"
      pending={restore.isPending}
      blocked={!instanceClass || !network.isReady}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextRow
        id="restore-id"
        label="New identifier"
        hint="Letters, digits and hyphens."
        error={errors.id}
        value={id}
        onChange={(next) => {
          setId(next);
          setErrors({});
        }}
      />
      <Field>
        <FieldLabel>Class</FieldLabel>
        {instanceClass ? <ConsoleSelect label="Class" value={instanceClass} options={classOptions(classes, instanceClass)} onChange={setPicked} /> : <Skeleton className="h-8 w-full" />}
        {errors.instanceClass ? <FieldError>{errors.instanceClass}</FieldError> : null}
      </Field>
      <NetworkFields network={network} errors={errors} onChange={() => setErrors({})} />
      <CheckRow label="Deletion protection" checked={deletionProtection} onChange={setProtection} />
      {errors.root ? <FieldError>{errors.root}</FieldError> : null}
    </FormDialog>
  );
}
