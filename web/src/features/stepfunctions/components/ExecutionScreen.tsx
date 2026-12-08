"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { FormDialog } from "@/components/console/FormDialog";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { RadioRow } from "@/components/console/RadioRow";
import { DetailPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";

import { useExecution, useRedriveExecution, useSendToken, useStopExecution } from "../hooks/use-stepfunctions";
import { durationText, machineHref, prettyJson, STEP_LABELS, STEP_TYPES } from "../lib/stepfunctions";
import { stopSchema, tokenSchema } from "../schemas/stepfunctions-schemas";
import type { TExecution, TStep, TWaiting } from "../types";
import { CheckList, ExecutionStatus, JsonField, LogLines, MachineLink, machineArnOf, mono, none, ROOT, StatesNotice, stamp } from "./parts";

function VerdictPanel({ x }: { x: TExecution }) {
  return (
    <ConsoleContainer title="Why it ended this way" description={x.status === "RUNNING" ? "Read again every 2 seconds while it runs." : undefined}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <ExecutionStatus status={x.status} />
          <span className="num text-sm text-counter">{durationText(x.ms)}</span>
        </div>
        <p className="font-bold">{x.verdict}</p>
        {x.checks.length ? <CheckList checks={x.checks} label="Checks for this execution" /> : null}
        {x.log.length ? (
          <>
            <p className="text-sm font-bold">The function&apos;s log around its last attempt</p>
            <LogLines lines={x.log} label="Function log" />
          </>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

type TOutcome = "success" | "failure";

function CallbackPanel({ waiting }: { waiting: TWaiting }) {
  const send = useSendToken();
  const f = useDialogSave(send, "Step Functions refused the callback");
  const [token, setToken] = useState(waiting.tokens[0] ?? "");
  const [outcome, setOutcome] = useState<TOutcome>("success");
  const [output, setOutput] = useState('{\n  "approved": true\n}');
  const [error, setError] = useState("Rejected");
  const [cause, setCause] = useState("");
  const submit = () =>
    f.save(tokenSchema, outcome === "success" ? { outcome, token, output } : { outcome, token, error, cause }, {
      toast: () => (outcome === "success" ? `Success sent to ${waiting.state}` : `Failure sent to ${waiting.state}`),
      then: () => undefined,
    });
  return (
    <ConsoleContainer
      title={`${waiting.state} waits for a callback`}
      description="A task with .waitForTaskToken pauses until something sends its token back. Your worker would call SendTaskSuccess or SendTaskFailure; send one from here instead."
      actions={
        <ConsoleButton variant="primary" onClick={submit} disabled={f.pending || !token}>
          {f.pending ? "Sending…" : outcome === "success" ? "Send success" : "Send failure"}
        </ConsoleButton>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Refused problem={f.problem} title="Not sent" />
        <p className="text-sm">Waiting since {stamp(waiting.since)}. The token was found in the task&apos;s parameters.</p>
        {waiting.tokens.length > 1 ? (
          <RadioRow label="Token" value={token} onChange={setToken} options={waiting.tokens.map((t, i) => ({ value: t, label: `Token ${i + 1}`, hint: `${t.slice(0, 24)}…` }))} />
        ) : null}
        <div className="flex flex-col gap-1">
          <span className="text-sm font-bold">Task token</span>
          <CopyText value={token} label="Task token" />
        </div>
        <RadioRow<TOutcome>
          label="Outcome"
          value={outcome}
          onChange={setOutcome}
          options={[
            { value: "success", label: "Success", hint: "The state ends with this output" },
            { value: "failure", label: "Failure", hint: "The state fails with this error; Retry and Catch apply" },
          ]}
        />
        {outcome === "success" ? (
          <JsonField id="cb-output" label="Output" value={output} onChange={setOutput} issue={f.issues.output} hint="JSON: what the state passes on." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <TextField id="cb-error" label="Error" value={error} onChange={setError} issue={f.issues.error} hint="A Catch can match it by name." />
            <TextField id="cb-cause" label="Cause" value={cause} onChange={setCause} issue={f.issues.cause} />
          </div>
        )}
      </form>
    </ConsoleContainer>
  );
}

const attemptsText = (s: TStep) => {
  if (!s.attempts.length) return none;
  const failed = s.attempts.filter((a) => !a.ok);
  if (s.attempts.length === 1) return failed.length ? <span className="break-all">{failed[0].error ?? "Failed"}</span> : "1";
  return (
    <span className="flex flex-col">
      <span className="num">{s.attempts.length}</span>
      {failed.length ? <span className="text-xs break-all text-counter">{[...new Set(failed.map((a) => a.error ?? "Failed"))].join(", ")}</span> : null}
    </span>
  );
};

function TimelinePanel({ x, picked, onPick }: { x: TExecution; picked: number | null; onPick: (i: number) => void }) {
  const rows = x.steps.map((s, i) => ({ ...s, i }));
  return (
    <ConsoleContainer
      title="States it went through"
      counter={`(${x.steps.length})`}
      description={`From the execution's ${x.events.toLocaleString("en-US")} history events. Indented states ran inside a Parallel branch or a Map iteration.`}
    >
      <SimpleTable<TStep & { i: number }>
        rows={rows}
        keyOf={(s) => String(s.i)}
        empty="No state has started yet."
        columns={[
          {
            header: "State",
            cell: (s) => (
              <span className="flex flex-col" style={{ paddingLeft: `${s.depth * 1.25}rem` }}>
                <span className="font-bold break-all">{s.name}</span>
                {s.iteration !== null ? <span className="text-xs text-counter">Iteration {s.iteration}</span> : null}
              </span>
            ),
          },
          { header: "Type", cell: (s) => s.type },
          { header: "Status", cell: (s) => <StatusIndicator type={STEP_TYPES[s.status]}>{STEP_LABELS[s.status]}</StatusIndicator> },
          { header: "Started", cell: (s) => stamp(s.entered) },
          { header: "Duration", cell: (s) => <span className="num">{durationText(s.ms)}</span>, numeric: true },
          { header: "Attempts", cell: attemptsText },
          {
            header: "Data",
            cell: (s) =>
              s.input !== null || s.output !== null ? (
                <RowAction label={`Show input and output of ${s.name}${s.iteration !== null ? ` iteration ${s.iteration}` : ""}`} onClick={() => onPick(s.i)}>
                  {picked === s.i ? "Shown below" : "Show"}
                </RowAction>
              ) : (
                none
              ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}

function DataPanel({ title, input, output, error }: { title: string; input: string | null; output: string | null; error?: string }) {
  return (
    <ConsoleContainer title={title}>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-bold">Input</span>
          {input !== null ? <JsonBlock text={prettyJson(input)} label={`${title}: input`} /> : <span className="text-sm text-counter">Not recorded</span>}
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-bold">{error ? "Error" : "Output"}</span>
          {error ? (
            <p className="font-mono text-[13px] break-all">{error}</p>
          ) : output !== null ? (
            <JsonBlock text={prettyJson(output)} label={`${title}: output`} />
          ) : (
            <span className="text-sm text-counter">None yet</span>
          )}
        </div>
      </div>
    </ConsoleContainer>
  );
}

function StopDialog({ arn, onClose }: { arn: string; onClose: () => void }) {
  const f = useDialogSave(useStopExecution(), "Step Functions refused to stop the execution");
  const [error, setError] = useState("");
  const [cause, setCause] = useState("");
  return (
    <FormDialog
      title="Stop the execution?"
      description="It ends as Aborted at once: the state that is running doesn't get to finish, and no Catch runs."
      submitLabel="Stop execution"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(stopSchema, { arn, error, cause }, { toast: () => "Execution stopped", then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not stopped" />
      <TextField id="stop-error" label="Error (optional)" value={error} onChange={setError} issue={f.issues.error} />
      <TextField id="stop-cause" label="Cause (optional)" value={cause} onChange={setCause} issue={f.issues.cause} />
    </FormDialog>
  );
}

export function ExecutionScreen({ arn }: { arn: string }) {
  const query = useExecution(arn);
  const redrive = useRedriveExecution();
  const [stopping, setStopping] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const x = query.data;
  const machineArn = machineArnOf(arn);
  const machineName = machineArn.split(":").pop() || "State machine";
  const step = x && picked !== null ? x.steps[picked] : undefined;
  return (
    <DetailPage
      root={ROOT}
      section={machineName}
      sectionHref={machineHref(machineArn)}
      name={x?.name ?? (arn.split(":").pop() || "Execution")}
      noun="execution"
      missingCode="EXECUTION_NOT_FOUND"
      notice={<StatesNotice />}
      query={query}
      actions={
        x ? (
          <>
            {x.redrivable ? (
              <ConsoleButton
                disabled={redrive.isPending}
                onClick={() =>
                  redrive.mutate(
                    { arn: x.arn },
                    { onSuccess: () => toast.success("Execution redriven: it starts again from the state that failed"), onError: (e) => toast.error(errorMessage(e, "Step Functions refused to redrive")) },
                  )
                }
              >
                {redrive.isPending ? "Redriving…" : "Redrive"}
              </ConsoleButton>
            ) : null}
            {x.status === "RUNNING" ? <ConsoleButton onClick={() => setStopping(true)}>Stop execution</ConsoleButton> : null}
          </>
        ) : null
      }
    >
      {x ? (
        <>
          <VerdictPanel x={x} />
          {x.waiting && x.status === "RUNNING" ? <CallbackPanel key={x.waiting.tokens[0]} waiting={x.waiting} /> : null}
          <TimelinePanel x={x} picked={picked} onPick={setPicked} />
          {step ? (
            <DataPanel
              title={`${step.name}${step.iteration !== null ? `, iteration ${step.iteration}` : ""}`}
              input={step.input}
              output={step.output}
              error={step.status === "failed" || step.status === "caught" ? (step.attempts.at(-1)?.error ?? undefined) : undefined}
            />
          ) : null}
          <DataPanel title="Execution input and output" input={x.input} output={x.output} error={x.error ? `${x.error}${x.cause ? `: ${x.cause}` : ""}` : undefined} />
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "ARN", value: mono(x.arn) },
                { label: "State machine", value: <MachineLink arn={x.machineArn} name={x.machineName} /> },
                { label: "Started", value: stamp(x.start) },
                { label: "Ended", value: x.stop ? stamp(x.stop) : "Still running" },
                { label: "Duration", value: durationText(x.ms) },
                { label: "Redrives", value: <span className="num">{x.redriveCount}</span> },
                { label: "History events", value: <span className="num">{x.events.toLocaleString("en-US")}</span> },
              ]}
            />
          </ConsoleContainer>
          {stopping ? <StopDialog arn={x.arn} onClose={() => setStopping(false)} /> : null}
        </>
      ) : null}
    </DetailPage>
  );
}
