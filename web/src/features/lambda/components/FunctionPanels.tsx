"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { RefreshButton } from "@/components/console/RefreshButton";
import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { RuleLink, TargetText } from "@/features/events/components/parts";
import { prettyJson } from "@/features/events/lib/targets";
import { formatTime } from "@/lib/format";

import { useLog, useRevealEnvironment } from "../hooks/use-lambda";
import { useTestEvent } from "../hooks/use-test-event";
import { addPermissionCommand } from "../lib/commands";
import type { TFunctionDetails, TMapping, TPermission, TRuleTrigger } from "../types";

const mono = "max-h-80 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap";

const RULE_ACCESS: Record<TRuleTrigger["access"], { type: "success" | "error" | "info"; text: string }> = {
  allowed: { type: "success", text: "May call it" },
  refused: { type: "error", text: "Refused by the function's policy" },
  missing: { type: "error", text: "The function doesn't exist" },
  unknown: { type: "info", text: "Can't tell from the policy" },
};

export function TestPanel({ fn }: { fn: TFunctionDetails }) {
  const { form, run, invoke, errors } = useTestEvent(fn.name);
  const result = invoke.data;
  return (
    <ConsoleContainer title="Test" description="Calls the function with an event, as a trigger would, and shows what it returned and logged.">
      {fn.runnable ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-2">
          <form onSubmit={run} noValidate className="flex flex-col gap-3">
            <Field data-invalid={Boolean(errors.event)}>
              <FieldLabel htmlFor="test-event">Event</FieldLabel>
              <Textarea id="test-event" spellCheck={false} className="h-40 resize-y rounded-lg border-control font-mono text-[13px] leading-5" {...form.register("event")} />
              <FieldError errors={[errors.event]} />
            </Field>
            <div>
              <ConsoleButton type="submit" variant="primary" disabled={invoke.isPending || fn.state !== "Active"}>
                {invoke.isPending ? "Running…" : "Test"}
              </ConsoleButton>
            </div>
          </form>
          <ResetOnLeave>
            <div aria-live="polite" className="flex min-w-0 flex-col gap-3">
              {invoke.isError ? <ConsoleAlert type="error" title="It couldn't be called">{invoke.error.message}</ConsoleAlert> : null}
              {result ? (
                <>
                  {result.functionError ? (
                    <StatusIndicator type="error">The function failed ({result.functionError})</StatusIndicator>
                  ) : (
                    <StatusIndicator type="success">It returned</StatusIndicator>
                  )}
                  <pre aria-label="Result" className={mono}>
                    {prettyJson(result.payload) || "Nothing"}
                  </pre>
                  {result.log ? (
                    <>
                      <span className="font-bold">Log of this call</span>
                      <pre aria-label="Log of this call" className={mono}>
                        {result.log.trimEnd()}
                      </pre>
                    </>
                  ) : null}
                </>
              ) : invoke.isError ? null : (
                <p className="text-muted-foreground">What it returns is shown here.</p>
              )}
            </div>
          </ResetOnLeave>
        </div>
      ) : (
        <ConsoleAlert type="warning" title="This emulator can't run it">
          It runs only Node.js and Python. Run this function on your machine, with its AWS calls going to the emulator.
        </ConsoleAlert>
      )}
    </ConsoleContainer>
  );
}

const MappingSource = ({ m }: { m: TMapping }) => (m.sourceArn ? <TargetText arn={m.sourceArn} /> : <span>-</span>);

export function TriggersPanel({ fn }: { fn: TFunctionDetails }) {
  const refused = fn.rules.filter((r) => r.access === "refused");
  const none = fn.mappings.length + fn.rules.length + fn.urls.length === 0;
  return (
    <ConsoleContainer title="Triggers" description="What calls this function, and whether its policy lets it.">
      {none ? (
        <p className="text-muted-foreground">Nothing triggers it. Add a queue trigger, a rule or a URL with Terraform or the AWS CLI.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {fn.mappings.length ? (
            <SimpleTable<TMapping>
              rows={fn.mappings}
              keyOf={(m) => m.uuid}
              empty=""
              columns={[
                { header: "Queue or stream", cell: (m) => <MappingSource m={m} /> },
                { header: "State", cell: (m) => <StatusIndicator type={m.state === "Enabled" ? "success" : "stopped"}>{m.state ?? "-"}</StatusIndicator> },
                { header: "Batch size", cell: (m) => <span className="num">{m.batchSize ?? "-"}</span> },
                { header: "Last result", cell: (m) => m.lastResult ?? "-" },
              ]}
            />
          ) : null}
          {fn.rules.length ? (
            <SimpleTable<TRuleTrigger>
              rows={fn.rules}
              keyOf={(r) => r.arn}
              empty=""
              columns={[
                { header: "EventBridge rule", cell: (r) => <RuleLink bus={r.bus} name={r.name} /> },
                { header: "Event bus", cell: (r) => r.bus },
                { header: "May it call?", cell: (r) => <StatusIndicator type={RULE_ACCESS[r.access].type}>{RULE_ACCESS[r.access].text}</StatusIndicator> },
              ]}
            />
          ) : null}
          {refused.map((r) => (
            <div key={r.arn} className="flex flex-col gap-2">
              <p>
                <span className="font-bold">{r.name}</span> calls it only after this permission. Nothing tells the sender meanwhile.{" "}
                <CopyText value={addPermissionCommand(fn.name, r.name, r.arn)} label={`permission for ${r.name}`} iconOnly />
              </p>
              <pre aria-label={`Permission for ${r.name}`} className={mono}>
                {addPermissionCommand(fn.name, r.name, r.arn)}
              </pre>
            </div>
          ))}
          {fn.urls.map((u) => (
            <div key={u.url} className="flex flex-col gap-1">
              <span className="font-bold">Function URL</span>
              <CopyText value={u.url} label="function URL" />
              <span className="text-counter">
                Authentication: {u.authType === "NONE" ? "none" : u.authType}. The address is inside the emulator&apos;s container: your machine can&apos;t reach it.
              </span>
            </div>
          ))}
        </div>
      )}
    </ConsoleContainer>
  );
}

export function PermissionsPanel({ fn }: { fn: TFunctionDetails }) {
  return (
    <ConsoleContainer title="Resource policy" description="Which services and accounts may call it.">
      <SimpleTable<TPermission>
        rows={fn.permissions}
        keyOf={(p) => `${p.sid ?? ""} ${p.principal} ${p.sourceArn ?? ""}`}
        empty="No statements: no AWS service may call it."
        columns={[
          { header: "Statement", cell: (p) => p.sid ?? "-" },
          { header: "Principal", cell: (p) => p.principal || "-" },
          { header: "Only from", cell: (p) => (p.sourceArn ? <span className="font-mono text-[13px] break-all">{p.sourceArn}</span> : "Anything") },
        ]}
      />
    </ConsoleContainer>
  );
}

function EnvironmentValues({ name }: { name: string }) {
  const reveal = useRevealEnvironment(name);
  if (reveal.data) {
    const rows = Object.entries(reveal.data.variables).map(([key, value]) => ({ key, value }));
    return (
      <SimpleTable<{ key: string; value: string }>
        rows={rows}
        keyOf={(r) => r.key}
        empty="None"
        columns={[
          { header: "Name", cell: (r) => <span className="font-mono text-[13px]">{r.key}</span> },
          { header: "Value", cell: (r) => <span className="font-mono text-[13px] break-all">{r.value}</span> },
        ]}
      />
    );
  }
  return (
    <span>
      <ConsoleButton variant="link" className="h-auto px-0 py-0 underline underline-offset-4" aria-label="Show the values of the environment variables" disabled={reveal.isPending} onClick={() => reveal.mutate()}>
        {reveal.isPending ? "Reading…" : "Show values"}
      </ConsoleButton>
      {reveal.isError ? <span className="ml-2 text-negative">{reveal.error.message}</span> : null}
    </span>
  );
}

/** A value may be a secret: read only when asked for, and forgotten when the page is left. */
export function EnvironmentPanel({ fn }: { fn: TFunctionDetails }) {
  return (
    <ConsoleContainer title="Environment variables" description={fn.environmentNames.length ? fn.environmentNames.join(", ") : undefined}>
      {fn.environmentNames.length ? (
        <ResetOnLeave>
          <EnvironmentValues name={fn.name} />
        </ResetOnLeave>
      ) : (
        <p className="text-muted-foreground">None.</p>
      )}
    </ConsoleContainer>
  );
}

export function LogPanel({ fn }: { fn: TFunctionDetails }) {
  const log = useLog(fn.name);
  const data = log.data;
  return (
    <ConsoleContainer
      title="Log"
      description={
        <span>
          The latest stream of <span className="font-mono text-[13px]">{fn.logGroup}</span>, last 100 lines.
        </span>
      }
      actions={<RefreshButton onClick={() => log.refetch()} spinning={log.isFetching} />}
    >
      {log.isError ? (
        <ConsoleAlert type="error" title="The log couldn't be read">
          {log.error.message}
        </ConsoleAlert>
      ) : !data ? (
        <p className="text-muted-foreground">Reading…</p>
      ) : !data.exists ? (
        <ConsoleAlert title="No log yet">
          Lambda writes one only when the function&apos;s role may: logs:CreateLogGroup, logs:CreateLogStream and logs:PutLogEvents.{" "}
          {fn.role ? (
            <Link href={`/iam/roles/${encodeURIComponent(fn.role.split("/").pop() ?? "")}`} className="font-bold text-link hover:underline">
              Its role
            </Link>
          ) : (
            "Its role"
          )}{" "}
          may need AWSLambdaBasicExecutionRole.
        </ConsoleAlert>
      ) : data.events.length === 0 ? (
        <p className="text-muted-foreground">Nothing logged yet.</p>
      ) : (
        <pre aria-label="Log" className={mono}>
          {data.events.map((e) => `${formatTime(e.time)}  ${e.message}`).join("\n")}
        </pre>
      )}
    </ConsoleContainer>
  );
}
