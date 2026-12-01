"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { errorMessage } from "@/lib/form-errors";

import { runActionApi } from "../api/rds-api";
import { useRdsMutation } from "../hooks/use-rds";
import type { TInstanceAction } from "../schemas/rds-schemas";
import type { TInstanceDetails } from "../types";
import { DeleteDatabaseDialog } from "./DeleteDatabaseDialog";
import { ModifyDialog } from "./ModifyDialog";
import { TakeSnapshotDialog } from "./SnapshotDialogs";

const DOING: Record<TInstanceAction, string> = { start: "Starting", stop: "Stopping", reboot: "Rebooting" };

/** Offered by state, as the API accepts them. A cluster's instance has no storage, snapshots or stop of its own. */
export function InstanceActions({ db }: { db: TInstanceDetails }) {
  const router = useRouter();
  const [open, setOpen] = useState<"modify" | "snapshot" | "delete" | null>(null);
  const run = useRdsMutation((action: TInstanceAction) => runActionApi(db.id, action));
  const available = db.status === "available";
  const replicated = db.replicaOf !== null || db.replicas.length > 0;

  const act = async (action: TInstanceAction) => {
    try {
      await run.mutateAsync(action);
      toast.success(`${DOING[action]} ${db.id}`);
    } catch (err) {
      toast.error(errorMessage(err, "The action failed"));
    }
  };
  const close = () => setOpen(null);
  return (
    <>
      {db.clusterId ? null : (
        <>
          <ConsoleButton disabled={db.status !== "stopped" || run.isPending} onClick={() => void act("start")}>
            Start
          </ConsoleButton>
          <ConsoleButton disabled={!available || replicated || run.isPending} title={replicated ? "A replica, or a database that has one, can't be stopped" : undefined} onClick={() => void act("stop")}>
            Stop
          </ConsoleButton>
        </>
      )}
      <ConsoleButton disabled={!available || run.isPending} onClick={() => void act("reboot")}>
        Reboot
      </ConsoleButton>
      <ConsoleButton disabled={!available} onClick={() => setOpen("modify")}>
        Modify
      </ConsoleButton>
      {db.clusterId ? null : (
        <ConsoleButton disabled={!available} onClick={() => setOpen("snapshot")}>
          Take snapshot
        </ConsoleButton>
      )}
      <ConsoleButton disabled={db.deletionProtection || db.status === "deleting"} title={db.deletionProtection ? "Turn off deletion protection first" : undefined} onClick={() => setOpen("delete")}>
        Delete
      </ConsoleButton>
      {open === "modify" ? <ModifyDialog db={db} onClose={close} /> : null}
      {open === "snapshot" ? <TakeSnapshotDialog databaseId={db.id} onClose={close} /> : null}
      {open === "delete" ? (
        <DeleteDatabaseDialog
          db={db}
          onClose={close}
          onDeleted={() => {
            close();
            router.push("/rds/databases");
          }}
        />
      ) : null}
    </>
  );
}
