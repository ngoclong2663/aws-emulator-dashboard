"use client";

import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { FieldError } from "@/components/ui/field";

import { deleteInstanceApi } from "../api/rds-api";
import { useRdsMutation } from "../hooks/use-rds";
import { problemOf, type TErrors } from "../lib/form";
import { snapshotName } from "../lib/status";
import { rdsKeys } from "../query-keys";
import type { TInstanceDetails } from "../types";
import { TextRow } from "./NetworkFields";

type TKeep = "snapshot" | "nothing";

/** AWS takes no final snapshot of a replica or of a cluster's instance. */
export function DeleteDatabaseDialog({ db, onClose, onDeleted }: { db: TInstanceDetails; onClose: () => void; onDeleted: () => void }) {
  const part = db.clusterId !== null || db.replicaOf !== null;
  const [keep, setKeep] = useState<TKeep>("snapshot");
  const [name, setName] = useState(() => snapshotName(db.id));
  const [typed, setTyped] = useState("");
  const [errors, setErrors] = useState<TErrors<"finalSnapshot">>({});
  const withSnapshot = !part && keep === "snapshot";
  const del = useRdsMutation((finalSnapshot: string) => deleteInstanceApi(db.id, finalSnapshot), rdsKeys.instance(db.id));
  const goes = ["Its automated backups", ...(db.secretArn ? ["the secret with its password"] : [])].join(" and ");

  const submit = async () => {
    if (withSnapshot && !name.trim()) return setErrors({ finalSnapshot: "Enter an identifier" });
    setErrors({});
    try {
      await del.mutateAsync(withSnapshot ? name.trim() : "");
      toast.success(`Deleting ${db.id}`);
      onDeleted();
    } catch (err) {
      setErrors(problemOf(err, ["finalSnapshot"] as const, { SNAPSHOT_ALREADY_EXISTS: "finalSnapshot" }, "The database could not be deleted"));
    }
  };

  return (
    <FormDialog
      title="Delete database"
      description={
        <>
          Deletes {db.id}. {goes} go with it. There is no undo.
          {db.replicas.length ? ` Its replicas become databases of their own: ${db.replicas.join(", ")}.` : ""}
        </>
      }
      submitLabel="Delete"
      pending={del.isPending}
      blocked={typed !== db.id}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {part ? null : (
        <>
          <RadioRow
            label="Data"
            value={keep}
            onChange={(next) => {
              setKeep(next);
              setErrors({});
            }}
            options={[
              { value: "snapshot", label: "Take a final snapshot", hint: "It can be restored later" },
              { value: "nothing", label: "Delete the data", hint: "Nothing is kept" },
            ]}
          />
          {keep === "snapshot" ? (
            <TextRow
              id="final-snapshot"
              label="Final snapshot"
              error={errors.finalSnapshot}
              value={name}
              onChange={(next) => {
                setName(next);
                setErrors({});
              }}
            />
          ) : null}
        </>
      )}
      <TextRow id="confirm-delete" label={`To confirm, enter ${db.id}`} value={typed} onChange={setTyped} />
      {errors.root ? <FieldError>{errors.root}</FieldError> : null}
    </FormDialog>
  );
}
