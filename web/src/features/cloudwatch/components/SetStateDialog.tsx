"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { useSetAlarmState } from "../hooks/use-cloudwatch";
import { stateText } from "../lib/cloudwatch";
import type { TAlarm, TAlarmState } from "../types";

const STATES: TAlarmState[] = ["ALARM", "OK", "INSUFFICIENT_DATA"];

export function SetStateDialog({ alarm, onClose }: { alarm: TAlarm; onClose: () => void }) {
  const set = useSetAlarmState();
  const [state, setState] = useState<TAlarmState>(alarm.state === "ALARM" ? "OK" : "ALARM");
  const [reason, setReason] = useState("Testing the alarm's actions from Emulator Console");
  const [problem, setProblem] = useState<string | null>(null);
  const blank = !reason.trim();
  return (
    <FormDialog
      title="Set alarm state"
      description={alarm.name}
      submitLabel="Set state"
      pending={set.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (blank) return;
        setProblem(null);
        set.mutate(
          { name: alarm.name, state, reason: reason.trim() },
          {
            onSuccess: () => {
              toast.success(`${alarm.name} set to ${stateText(state)}`);
              onClose();
            },
            onError: (err) => setProblem(errorMessage(err, "CloudWatch refused the change")),
          },
        );
      }}
    >
      <ConsoleAlert type="warning" title="The actions run">
        The alarm notifies as for a real change. At its next evaluation, about 30 seconds later, it goes back to the state its data says.
      </ConsoleAlert>
      <Field>
        <FieldLabel>New state</FieldLabel>
        <ConsoleSelect label="New state" value={state} onChange={setState} options={STATES.map((s) => ({ value: s, label: stateText(s) }))} />
      </Field>
      <Field data-invalid={blank}>
        <FieldLabel htmlFor="state-reason">Reason</FieldLabel>
        <Input id="state-reason" autoComplete="off" value={reason} aria-invalid={blank} onChange={(e) => setReason(e.target.value)} />
        <FieldDescription>Shown as the alarm&apos;s reason and in the notification.</FieldDescription>
        <FieldError errors={blank ? [{ message: "Enter a reason" }] : []} />
      </Field>
      {problem ? (
        <ConsoleAlert type="error" title="CloudWatch refused the change">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
