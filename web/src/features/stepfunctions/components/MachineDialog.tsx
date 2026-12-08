"use client";

import { useState } from "react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useLogGroups } from "@/features/cloudwatch/hooks/use-cloudwatch";
import { useRoles } from "@/features/iam/hooks/use-iam-queries";
import { ApiClientError } from "@/lib/api-client";

import { usePutMachine } from "../hooks/use-stepfunctions";
import { SAMPLE_DEFINITION, TYPE_LABELS } from "../lib/stepfunctions";
import { LOG_LEVELS, machineSchema, MACHINE_TYPES } from "../schemas/stepfunctions-schemas";
import type { TMachine, TMachineType } from "../types";
import { err, JsonField, Toggle } from "./parts";

type TDiagnostic = { severity: string; code: string; message: string; location: string | null };

const LEVEL_LABELS: Record<(typeof LOG_LEVELS)[number], string> = { OFF: "Off", ALL: "All events", ERROR: "Errors", FATAL: "Fatal errors only" };

function RoleSelect({ value, onChange, issue }: { value: string; onChange: (v: string) => void; issue?: string }) {
  const query = useRoles(true);
  const options = (query.data?.roles ?? []).map((r) => ({ value: r.arn, label: r.name }));
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel>Role</FieldLabel>
      {options.length ? (
        <ConsoleSelect label="Role" value={value} onChange={onChange} options={options} />
      ) : (
        <p className="text-sm">{query.isPending ? "Loading the roles…" : query.isError ? "The roles couldn't be listed." : "No roles yet: create one on the IAM pages that states.amazonaws.com may assume."}</p>
      )}
      <FieldDescription>Step Functions acts as this role to call your functions, queues and tables. The role&apos;s page shows what it may do.</FieldDescription>
      <FieldError errors={err(issue)} />
    </Field>
  );
}

function LogGroupSelect({ value, onChange, issue }: { value: string; onChange: (v: string) => void; issue?: string }) {
  const query = useLogGroups(true);
  const options = (query.data?.groups ?? []).map((g) => ({ value: g.name, label: g.name }));
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel>Log group</FieldLabel>
      {options.length ? (
        <ConsoleSelect label="Log group" value={value} onChange={onChange} options={options} />
      ) : (
        <p className="text-sm">{query.isPending ? "Loading the log groups…" : "No log groups yet: create one on the CloudWatch pages first."}</p>
      )}
      <FieldDescription>The role needs the logs:CreateLogDelivery family of actions, or Step Functions refuses.</FieldDescription>
      <FieldError errors={err(issue)} />
    </Field>
  );
}

type MachineDialogProps = { machine: TMachine | null; onClose: () => void; onSaved: (arn: string) => void };

/** Create a state machine, or change its definition, role and logging. */
export function MachineDialog({ machine, onClose, onSaved }: MachineDialogProps) {
  const put = usePutMachine();
  const f = useDialogSave(put, "Step Functions refused the state machine");
  const [name, setName] = useState(machine?.name ?? "");
  const [type, setType] = useState<TMachineType>(machine?.type ?? "STANDARD");
  const [definition, setDefinition] = useState(machine?.definition ?? SAMPLE_DEFINITION);
  const [roleArn, setRoleArn] = useState(machine?.roleArn ?? "");
  const [logLevel, setLogLevel] = useState<(typeof LOG_LEVELS)[number]>((machine?.logging.level as (typeof LOG_LEVELS)[number] | undefined) ?? "OFF");
  const [logGroup, setLogGroup] = useState(machine?.logging.logGroup ?? "");
  const [includeData, setIncludeData] = useState(machine?.logging.includeExecutionData ?? false);
  const e = put.error;
  const diagnostics = e instanceof ApiClientError && e.code === "INVALID_DEFINITION" ? ((e.details?.diagnostics as TDiagnostic[] | undefined) ?? []) : [];
  return (
    <FormDialog
      title={machine ? `Edit ${machine.name}` : "Create state machine"}
      description={machine ? "A new definition applies to executions started after you save." : "A workflow of states, written in Amazon States Language."}
      submitLabel={machine ? "Save" : "Create state machine"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(
          machineSchema,
          { arn: machine?.arn, name, type, definition, roleArn, logLevel, includeExecutionData: includeData, logGroup: logLevel === "OFF" ? null : logGroup || null },
          { toast: () => (machine ? `State machine ${name} saved` : `State machine ${name} created`), then: (r) => (onSaved(r.arn), onClose()) },
        );
      }}
    >
      {diagnostics.length ? (
        <ConsoleAlert type="error" title="Step Functions found problems in the definition">
          <ul className="flex flex-col gap-1">
            {diagnostics.map((d, i) => (
              <li key={`${d.code}-${i}`}>
                <span className="font-mono text-[13px] font-bold">{d.code}</span>
                {d.location ? <span className="font-mono text-[13px]"> at {d.location}</span> : null}: {d.message}
              </li>
            ))}
          </ul>
        </ConsoleAlert>
      ) : (
        <Refused problem={f.problem} title="Not saved" />
      )}
      {machine ? null : (
        <>
          <TextField id="sm-name" label="Name" value={name} onChange={setName} issue={f.issues.name} hint="Letters, digits, - and _. It can't change later." />
          <Field>
            <FieldLabel>Type</FieldLabel>
            <RadioRow<TMachineType>
              label="Type"
              value={type}
              onChange={setType}
              options={MACHINE_TYPES.map((t) => ({
                value: t,
                label: TYPE_LABELS[t],
                hint: t === "STANDARD" ? "Runs up to a year; each execution has a page and a history" : "Runs up to 5 minutes; you get the result at once, with no history",
              }))}
            />
          </Field>
        </>
      )}
      <JsonField id="sm-definition" label="Definition" rows={14} value={definition} onChange={setDefinition} issue={f.issues.definition} hint="JSON with StartAt and States. Step Functions checks it before saving." />
      <RoleSelect value={roleArn} onChange={setRoleArn} issue={f.issues.roleArn} />
      <Field>
        <FieldLabel>Logging</FieldLabel>
        <RadioRow<(typeof LOG_LEVELS)[number]> label="Logging" value={logLevel} onChange={setLogLevel} options={LOG_LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] }))} />
      </Field>
      {logLevel === "OFF" ? null : (
        <>
          <LogGroupSelect value={logGroup} onChange={setLogGroup} issue={f.issues.logGroup} />
          <Toggle checked={includeData} onChange={setIncludeData} label="Include inputs and outputs" hint="Each log event carries the state's data, up to 256 KB." />
        </>
      )}
    </FormDialog>
  );
}
