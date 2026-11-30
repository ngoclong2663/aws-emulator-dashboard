"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { runActionApi } from "../api/ec2-api";
import { useEc2Mutation } from "../hooks/use-ec2";
import { allows } from "../instance-state";
import type { TInstance, TInstanceAction } from "../types";

const DONE: Record<TInstanceAction, string> = { start: "Starting", stop: "Stopping", reboot: "Rebooting", terminate: "Terminating" };

/** Start, stop, reboot and terminate, for one instance or several. */
export function InstanceActions({ instances, onDone }: { instances: TInstance[]; onDone?: () => void }) {
  const [terminating, setTerminating] = useState(false);
  const run = useEc2Mutation((action: TInstanceAction) => runActionApi(action, instances.map((i) => i.id)));
  const states = instances.map((i) => i.state);
  const label = instances.length === 1 ? (instances[0].name ?? instances[0].id) : pluralize(instances.length, "instance");
  // One instance is confirmed by its ID, several by a word.
  const confirm = instances.length === 1 ? instances[0].id : "terminate";

  const act = async (action: TInstanceAction) => {
    try {
      await run.mutateAsync(action);
      toast.success(`${DONE[action]} ${label}`);
      setTerminating(false);
      onDone?.();
    } catch (err) {
      toast.error(errorMessage(err, "The action failed"));
    }
  };
  const button = (action: TInstanceAction, text: string) => (
    <ConsoleButton disabled={!allows(action, states) || run.isPending} onClick={() => (action === "terminate" ? setTerminating(true) : void act(action))}>
      {text}
    </ConsoleButton>
  );

  return (
    <>
      {button("start", "Start")}
      {button("stop", "Stop")}
      {button("reboot", "Reboot")}
      {button("terminate", "Terminate")}
      <ConfirmDeleteDialog
        key={confirm}
        open={terminating && instances.length > 0}
        title={instances.length === 1 ? "Terminate instance" : "Terminate instances"}
        description={<>Terminates {label} and deletes the volumes set to go with it. There is no undo.</>}
        confirmText={confirm}
        pending={run.isPending}
        action="Terminate"
        pendingText="Terminating…"
        onOpenChange={setTerminating}
        onConfirm={() => void act("terminate")}
      />
    </>
  );
}
