"use client";

import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";

import { createListenerApi, updateListenerApi } from "../api/elb-api";
import { useElbMutation, useTargetGroups } from "../hooks/use-elb";
import { EMPTY_ACTION, formProblem, toBody, toForm } from "../lib/action-form";
import { actionSchema, updateListenerSchema, type TUpdateListenerBody } from "../schemas/elb-schemas";
import type { TListener, TLoadBalancerDetails } from "../types";
import { ActionFields } from "./ActionFields";

/** `listener` undefined: add one. Mounted only while open. */
export function ListenerDialog({ lb, listener, onClose }: { lb: TLoadBalancerDetails; listener?: TListener; onClose: () => void }) {
  const network = lb.type === "network";
  const groups = useTargetGroups({ vpc: lb.vpcId });
  const [port, setPort] = useState(listener ? String(listener.port) : network ? "5432" : "80");
  const [action, setAction] = useState(() => (listener ? toForm(listener.rules.find((r) => r.priority === null)?.actions[0]) : EMPTY_ACTION));
  const [errors, setErrors] = useState<{ port?: string; action?: string }>({});
  const save = useElbMutation((body: TUpdateListenerBody): Promise<unknown> => (listener ? updateListenerApi(listener.arn, body) : createListenerApi({ loadBalancerArn: lb.arn, ...body })));

  // An error goes as soon as what it is about changes. The action's can be about the port too.
  const changePort = (next: string) => {
    setPort(next);
    setErrors({});
  };
  const changeAction = (next: typeof action) => {
    setAction(next);
    setErrors((e) => ({ port: e.port }));
  };

  const submit = async () => {
    const number = /^\d+$/.test(port.trim()) ? Number(port) : 0;
    const portOk = updateListenerSchema.shape.port.safeParse(number);
    const problem = formProblem(action, number);
    if (!portOk.success || problem) return setErrors({ port: portOk.error?.issues[0]?.message, action: problem ?? undefined });
    setErrors({});
    try {
      await save.mutateAsync({ port: number, action: actionSchema.parse(toBody(action)) });
      toast.success(listener ? "Saved the listener" : `Added listener ${network ? "TCP" : "HTTP"}:${number}`);
      onClose();
    } catch (err) {
      const message = errorMessage(err, "The listener could not be saved");
      const onPort = errorField(err) === "port" || (err instanceof ApiClientError && err.code === "LISTENER_ALREADY_EXISTS");
      setErrors(onPort ? { port: message } : { action: message });
    }
  };

  return (
    <FormDialog
      title={listener ? "Edit listener" : "Add listener"}
      description={listener ? "Its port and default action. Its other rules stay." : `To load balancer ${lb.name}.`}
      submitLabel={listener ? "Save" : "Add listener"}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field data-invalid={Boolean(errors.port)}>
        <FieldLabel htmlFor="listener-port">{network ? "TCP" : "HTTP"} port</FieldLabel>
        <Input id="listener-port" type="number" min={1} max={65535} value={port} onChange={(e) => changePort(e.target.value)} />
        <FieldDescription>In the emulator, only the listener with the lowest port number can be reached.</FieldDescription>
        {errors.port ? <FieldError>{errors.port}</FieldError> : null}
      </Field>
      <Field>
        <FieldLabel>Default action</FieldLabel>
        <ActionFields value={action} onChange={changeAction} groups={groups.data?.targetGroups ?? []} type={lb.type} loadBalancerArn={lb.arn} error={errors.action} />
      </Field>
    </FormDialog>
  );
}
