"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { issuesOf } from "@/features/apigateway/lib/form";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorField, errorMessage } from "@/lib/form-errors";

import { useDeleteMachine, useMachine, useStartExecution, useTestState } from "../hooks/use-stepfunctions";
import { durationText, executionHref, logGroupHref, MACHINES_HREF, prettyJson, TYPE_LABELS } from "../lib/stepfunctions";
import { startSchema, testStateSchema } from "../schemas/stepfunctions-schemas";
import type { TDecision, TExecutionSummary, TMachine, TMachineAlias, TMachineVersion, TRoleCheck, TStartResult, TStateInfo, TTestStateResult } from "../types";
import { ExecutionStatus, JsonField, linkClass, LogLines, mono, none, RoleLink, ROOT, StatesNotice, stamp, stateJson } from "./parts";
import { MachineDialog } from "./MachineDialog";

function SyncResult({ r }: { r: TStartResult }) {
  return (
    <div aria-label="Express result" className="flex flex-col gap-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {r.status ? <ExecutionStatus status={r.status} /> : null}
        <span className="num text-sm text-counter">{durationText(r.ms)}</span>
      </div>
      {r.error ? (
        <p className="font-bold">
          {r.error}
          {r.cause ? `: ${r.cause}` : ""}
        </p>
      ) : null}
      {r.output !== null ? (
        <>
          <p className="text-sm font-bold">Output</p>
          <JsonBlock text={prettyJson(r.output)} label="Output" />
        </>
      ) : null}
      {r.log.length ? (
        <>
          <p className="text-sm font-bold">From the state machine&apos;s log group</p>
          <LogLines lines={r.log} label="Execution log" />
        </>
      ) : null}
    </div>
  );
}

function StartPanel({ machine }: { machine: TMachine }) {
  const router = useRouter();
  const start = useStartExecution();
  const [input, setInput] = useState("{}");
  const [name, setName] = useState("");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<TStartResult | null>(null);
  const express = machine.type === "EXPRESS";
  const run = () => {
    const parsed = startSchema.safeParse({ arn: machine.arn, input, name: name.trim() || undefined });
    if (!parsed.success) return setIssues(issuesOf(parsed.error));
    setIssues({});
    setProblem(null);
    start.mutate(parsed.data, {
      onSuccess: (r) => {
        if (r.sync) setResult(r);
        else router.push(executionHref(r.arn));
      },
      onError: (e) => {
        const field = errorField(e);
        if (field) setIssues({ [field]: errorMessage(e, "Step Functions refused to start") });
        else setProblem(errorMessage(e, "Step Functions refused to start"));
      },
    });
  };
  return (
    <ConsoleContainer
      title="Start an execution"
      description={express ? "An Express state machine runs synchronously here: the result shows below, with the log lines of this run." : "Starts a run and opens its page, which follows it state by state."}
      actions={
        <ConsoleButton variant="primary" onClick={run} disabled={start.isPending}>
          {start.isPending ? "Starting…" : "Start execution"}
        </ConsoleButton>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <Refused problem={problem} title="Not started" />
        <JsonField id="sm-input" label="Input" value={input} onChange={setInput} issue={issues.input} hint="JSON, up to 256 KB. The first state gets it as $." />
        {express ? null : <TextField id="sm-exec-name" label="Name (optional)" value={name} onChange={setName} issue={issues.name} hint="A name not used before by this state machine; empty for a random one." />}
        {result ? <SyncResult r={result} /> : null}
      </form>
    </ConsoleContainer>
  );
}

const DECISION_TYPES: Record<TDecision, "success" | "error"> = { allowed: "success", implicitDeny: "error", explicitDeny: "error" };
const DECISION_WORDS: Record<TDecision, string> = { allowed: "Allowed", implicitDeny: "Not allowed", explicitDeny: "Denied" };

function RolePanel({ machine }: { machine: TMachine }) {
  const denied = machine.role.filter((r) => r.decision !== "allowed").length;
  return (
    <ConsoleContainer
      title="What the role may do"
      counter={machine.role.length ? `(${machine.role.length})` : undefined}
      description="The actions the tasks need, checked against the role's policies with the IAM policy simulator. The emulator enforces them: a task the role may not do fails."
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          Role:{" "}
          {machine.roleName ? <RoleLink name={machine.roleName} /> : none}
          {machine.roleExists ? null : <span className="ml-2 text-negative">doesn&apos;t exist: every task fails</span>}
        </p>
        {denied ? (
          <ConsoleAlert type="warning" title={`The role may not do ${denied === 1 ? "one action" : `${denied} actions`} a task needs`}>
            Add them to one of the role&apos;s policies, or the tasks below fail with AccessDenied.
          </ConsoleAlert>
        ) : null}
        <SimpleTable<TRoleCheck>
          rows={machine.role}
          keyOf={(r) => `${r.action}-${r.resource}`}
          empty="No task needs a permission: Pass, Wait, Choice and the like run without the role."
          columns={[
            { header: "Action", cell: (r) => mono(r.action) },
            { header: "Resource", cell: (r) => mono(r.resource) },
            { header: "Decision", cell: (r) => <StatusIndicator type={DECISION_TYPES[r.decision]}>{DECISION_WORDS[r.decision]}</StatusIndicator> },
            { header: "Needed by", cell: (r) => r.states.join(", ") },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

function StatesPanel({ machine }: { machine: TMachine }) {
  return (
    <ConsoleContainer title="States" counter={`(${machine.states.length})`} description={`In the order a run meets them, from ${machine.startAt || "StartAt"}. Indented states run inside a Parallel branch or a Map.`}>
      <SimpleTable<TStateInfo>
        rows={machine.states}
        keyOf={(s) => `${s.parent ?? ""}/${s.name}`}
        empty="No states."
        columns={[
          {
            header: "State",
            cell: (s) => (
              <span className="flex flex-col" style={{ paddingLeft: `${s.depth * 1.25}rem` }}>
                <span className="font-bold break-all">{s.name}</span>
                {s.unreachable ? <span className="text-xs text-negative">No state leads here</span> : null}
              </span>
            ),
          },
          { header: "Type", cell: (s) => (s.waitsForToken ? `${s.type} (waits for a callback)` : s.type) },
          { header: "Does", cell: (s) => s.target ?? none },
          { header: "Next", cell: (s) => (s.end ? "End" : s.next.length ? <span className="break-all">{s.next.join(", ")}</span> : none) },
          {
            header: "Errors",
            cell: (s) =>
              s.retry.length || s.catches.length || s.timeoutSeconds !== null ? (
                <span className="flex flex-col text-sm">
                  {s.retry.map((r) => (
                    <span key={r}>Retry {r}</span>
                  ))}
                  {s.catches.map((c) => (
                    <span key={`${c.errors.join(",")}-${c.next}`}>
                      Catch {c.errors.join(", ")} → {c.next}
                    </span>
                  ))}
                  {s.timeoutSeconds !== null ? <span>Times out after {s.timeoutSeconds} s</span> : null}
                </span>
              ) : (
                none
              ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}

function ExecutionsPanel({ machine }: { machine: TMachine }) {
  if (machine.type === "EXPRESS")
    return (
      <ConsoleContainer title="Executions" description="Express executions keep no history, so Step Functions doesn't list them. Start one above to see its result, or read the log group.">
        <p className="text-sm">{machine.logging.logGroup ? <Link href={logGroupHref(machine.logging.logGroup)} className={linkClass}>{machine.logging.logGroup}</Link> : "Logging is off."}</p>
      </ConsoleContainer>
    );
  return (
    <ConsoleContainer title="Executions" counter={`(${machine.executions.length})`} description="The 50 newest runs. Open one to see its states, and why it ended as it did.">
      <SimpleTable<TExecutionSummary>
        rows={machine.executions}
        keyOf={(x) => x.arn}
        empty="No executions yet: start one above."
        columns={[
          {
            header: "Name",
            cell: (x) => (
              <Link href={executionHref(x.arn)} className={`${linkClass} break-all`}>
                {x.name}
              </Link>
            ),
          },
          { header: "Status", cell: (x) => <ExecutionStatus status={x.status} /> },
          { header: "Started", cell: (x) => stamp(x.start) },
          { header: "Duration", cell: (x) => <span className="num">{x.start && x.stop ? durationText(Date.parse(x.stop) - Date.parse(x.start)) : x.status === "RUNNING" ? "Running" : "-"}</span>, numeric: true },
          { header: "Redrives", cell: (x) => <span className="num">{x.redriveCount}</span>, numeric: true },
        ]}
      />
    </ConsoleContainer>
  );
}

function TestStatePanel({ machine }: { machine: TMachine }) {
  const test = useTestState();
  const names = machine.states.filter((s) => !["Parallel", "Map"].includes(s.type)).map((s) => s.name);
  const [picked, setPicked] = useState(names[0] ?? "");
  const [state, setState] = useState(() => stateJson(machine.definition, names[0] ?? ""));
  const [input, setInput] = useState("{}");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<TTestStateResult | null>(null);
  const run = () => {
    const parsed = testStateSchema.safeParse({ state, input, roleArn: machine.roleArn });
    if (!parsed.success) return setIssues(issuesOf(parsed.error));
    setIssues({});
    setProblem(null);
    test.mutate(parsed.data, { onSuccess: setResult, onError: (e) => setProblem(errorMessage(e, "Step Functions refused the test")) });
  };
  return (
    <ConsoleContainer
      title="Test a state"
      description="Runs one state on an input, as the role, without starting an execution: see what it outputs and where it would go next. Change the state's JSON to try a fix before saving it."
      actions={
        <ConsoleButton onClick={run} disabled={test.isPending || !state}>
          {test.isPending ? "Testing…" : "Test state"}
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-4">
        <Refused problem={problem} title="Not tested" />
        {names.length ? (
          <ConsoleSelect
            label="State to test"
            value={picked}
            onChange={(n) => {
              setPicked(n);
              setState(stateJson(machine.definition, n));
              setResult(null);
            }}
            options={names.map((n) => ({ value: n, label: n }))}
          />
        ) : null}
        <div className="grid gap-4 lg:grid-cols-2">
          <JsonField id="ts-state" label="Its JSON" rows={8} value={state} onChange={setState} issue={issues.state} />
          <JsonField id="ts-input" label="Input" rows={8} value={input} onChange={setInput} issue={issues.input} />
        </div>
        {result ? (
          <div aria-label="Test result" className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-x-3">
              <StatusIndicator type={result.status === "SUCCEEDED" ? "success" : result.status === "CAUGHT_ERROR" || result.status === "RETRIABLE" ? "warning" : "error"}>{result.status}</StatusIndicator>
              {result.nextState ? <span className="text-sm">Next: {result.nextState}</span> : null}
            </div>
            {result.error ? (
              <p className="font-bold">
                {result.error}
                {result.cause ? `: ${result.cause}` : ""}
              </p>
            ) : null}
            {result.output !== null ? <JsonBlock text={prettyJson(result.output)} label="Test output" /> : null}
          </div>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

function VersionsPanel({ versions, aliases }: { versions: TMachineVersion[]; aliases: TMachineAlias[] }) {
  return (
    <ConsoleContainer title="Versions and aliases" counter={`(${versions.length + aliases.length})`} description="A version freezes a definition; an alias sends executions to one or two versions by weight.">
      <div className="flex flex-col gap-4">
        <SimpleTable<TMachineVersion>
          rows={versions}
          keyOf={(v) => v.arn}
          empty="No versions: publish one with the CLI or Terraform (publish = true)."
          columns={[
            { header: "Version", cell: (v) => <span className="num font-bold">{v.version}</span> },
            { header: "ARN", cell: (v) => mono(v.arn) },
            { header: "Created", cell: (v) => stamp(v.created) },
          ]}
        />
        {aliases.length ? (
          <SimpleTable<TMachineAlias>
            rows={aliases}
            keyOf={(a) => a.arn}
            empty="No aliases."
            columns={[
              { header: "Alias", cell: (a) => <span className="font-bold">{a.name}</span> },
              { header: "Routes", cell: (a) => a.routes.map((r) => `version ${r.version}: ${r.weight}%`).join(", ") },
              { header: "ARN", cell: (a) => mono(a.arn) },
            ]}
          />
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

function DetailsPanel({ machine }: { machine: TMachine }) {
  const l = machine.logging;
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "ARN", value: mono(machine.arn) },
          { label: "Type", value: TYPE_LABELS[machine.type] },
          { label: "Role", value: machine.roleName ? <RoleLink name={machine.roleName} /> : none },
          {
            label: "Logging",
            value:
              l.level === "OFF" || !l.logGroup ? (
                "Off"
              ) : (
                <span>
                  {l.level} to{" "}
                  <Link href={logGroupHref(l.logGroup)} className={`${linkClass} break-all`}>
                    {l.logGroup}
                  </Link>
                  {l.includeExecutionData ? ", with inputs and outputs" : ""}
                </span>
              ),
          },
          { label: "Timeout", value: machine.timeoutSeconds !== null ? `${machine.timeoutSeconds.toLocaleString("en-US")} s` : "None (a standard run may last a year)" },
          { label: "Description", value: machine.description || none },
          { label: "Created", value: stamp(machine.created) },
        ]}
      />
    </ConsoleContainer>
  );
}

export function MachineScreen({ arn }: { arn: string }) {
  const router = useRouter();
  const query = useMachine(arn);
  const remove = useDeleteMachine();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const m = query.data;
  const fallback = arn.split(":").pop() || "State machine";
  return (
    <DetailPage
      root={ROOT}
      section="State machines"
      sectionHref={MACHINES_HREF}
      name={m?.name ?? fallback}
      noun="state machine"
      missingCode="STATE_MACHINE_NOT_FOUND"
      notice={<StatesNotice />}
      query={query}
      actions={
        m ? (
          <>
            <ConsoleButton onClick={() => setDialog("delete")}>Delete</ConsoleButton>
            <ConsoleButton onClick={() => setDialog("edit")}>Edit</ConsoleButton>
          </>
        ) : null
      }
    >
      {m ? (
        <>
          {m.invalid ? (
            <ConsoleAlert type="warning" title="The definition couldn't be read">
              {m.invalid}
            </ConsoleAlert>
          ) : null}
          <StartPanel key={m.arn} machine={m} />
          <ExecutionsPanel machine={m} />
          <StatesPanel machine={m} />
          <RolePanel machine={m} />
          <TestStatePanel key={m.definition} machine={m} />
          <ConsoleContainer title="Definition" description="Amazon States Language, as Step Functions keeps it.">
            <JsonBlock text={m.definition} label="Definition" />
          </ConsoleContainer>
          <VersionsPanel versions={m.versions} aliases={m.aliases} />
          <DetailsPanel machine={m} />
          <PairsPanel title="Tags" pairs={m.tags} empty="No tags." />
          {dialog === "edit" ? <MachineDialog machine={m} onClose={() => setDialog(null)} onSaved={() => undefined} /> : null}
          <ConfirmDeleteDialog
            open={dialog === "delete"}
            title={`Delete state machine ${m.name}?`}
            description="Running executions are stopped, and its history goes with it. The role and the functions it calls stay."
            confirmText={m.name}
            pending={remove.isPending}
            onOpenChange={(open) => setDialog(open ? "delete" : null)}
            onConfirm={() =>
              remove.mutate(m.arn, {
                onSuccess: () => {
                  toast.success(`State machine ${m.name} deleted`);
                  router.push(MACHINES_HREF);
                },
                onError: (e) => toast.error(errorMessage(e, "Step Functions refused to delete the state machine")),
              })
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
