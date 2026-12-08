"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

import { machineHref, MACHINES_HREF, roleHref, STATUS_LABELS, STATUS_TYPES } from "../lib/stepfunctions";
import type { TCheck, TCheckResult, TExecutionStatus } from "../types";

export const ROOT = { label: "Step Functions", href: MACHINES_HREF };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const StatesNotice = () => (
  <ConsoleAlert>
    <span className="block max-w-[75ch]">
      AWS Emulator runs your state machines and the Lambda functions, queues and tables they call. It checks the state machine&apos;s role as AWS does: a task the role may not do fails with AccessDenied. Each page says what decided the result.
    </span>
  </ConsoleAlert>
);

export const none = <span className="text-counter">-</span>;
export const mono = (text: string) => <span className="font-mono text-[13px] break-all">{text}</span>;
export const stamp = (iso: string | null) => (iso ? <span className="num">{new Date(iso).toLocaleString("en-US", { hour12: false })}</span> : none);

export const MachineLink = ({ arn, name }: { arn: string; name: string }) => (
  <Link href={machineHref(arn)} className={`${linkClass} break-all`}>
    {name}
  </Link>
);

export const RoleLink = ({ name }: { name: string }) => (
  <Link href={roleHref(name)} className={`${linkClass} break-all`}>
    {name}
  </Link>
);

export const ExecutionStatus = ({ status }: { status: TExecutionStatus }) => <StatusIndicator type={STATUS_TYPES[status]}>{STATUS_LABELS[status]}</StatusIndicator>;

const CHECK_TYPES = { pass: "success", fail: "error", info: "info" } as const satisfies Record<TCheckResult, string>;
const CHECK_WORDS: Record<TCheckResult, string> = { pass: "Passed", fail: "Failed", info: "Note" };

/** The checks behind a verdict, one line each. */
export function CheckList({ checks, label }: { checks: TCheck[]; label: string }) {
  return (
    <ol aria-label={label} className="flex flex-col gap-1.5 text-sm">
      {checks.map((c, i) => (
        <li key={`${c.step}-${i}`} className="grid grid-cols-[8.5rem_1fr] gap-x-3 max-sm:grid-cols-1">
          <StatusIndicator type={CHECK_TYPES[c.result]} className="self-start">
            <span className="sr-only">{CHECK_WORDS[c.result]}: </span>
            {c.step}
          </StatusIndicator>
          <span>{c.text}</span>
        </li>
      ))}
    </ol>
  );
}

export const LogLines = ({ lines, label }: { lines: string[]; label: string }) => (
  <pre aria-label={label} className="max-h-56 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
    {lines.join("\n")}
  </pre>
);

export const err = (message: string | undefined) => (message ? [{ message }] : []);

type JsonFieldProps = { id: string; label: string; value: string; onChange: (v: string) => void; issue?: string; hint?: string; rows?: number };

/** A JSON text box: input, output or a definition. */
export function JsonField({ id, label, value, onChange, issue, hint, rows = 5 }: JsonFieldProps) {
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea id={id} rows={rows} spellCheck={false} autoComplete="off" className="font-mono text-[13px] leading-5" value={value} aria-invalid={Boolean(issue)} onChange={(e) => onChange(e.target.value)} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      <FieldError errors={err(issue)} />
    </Field>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (on: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2">
      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(on) => onChange(Boolean(on))} />
      <span>
        <span className="block font-bold">{label}</span>
        {hint ? <span className="text-xs text-counter">{hint}</span> : null}
      </span>
    </label>
  );
}

/** The machine's ARN from one of its executions' ARNs. */
export const machineArnOf = (executionArn: string) => executionArn.replace(":execution:", ":stateMachine:").replace(/:[^:]+$/, "");

/** A state's JSON from the definition, looking inside Parallel branches and Map steps too. */
export function stateJson(definition: string, name: string): string {
  const find = (states: Record<string, unknown> | undefined): unknown => {
    if (!states) return undefined;
    if (name in states) return states[name];
    for (const s of Object.values(states)) {
      const st = s as { Branches?: { States?: Record<string, unknown> }[]; ItemProcessor?: { States?: Record<string, unknown> }; Iterator?: { States?: Record<string, unknown> } };
      for (const b of [...(st.Branches ?? []), st.ItemProcessor, st.Iterator]) {
        const hit = find(b?.States);
        if (hit !== undefined) return hit;
      }
    }
    return undefined;
  };
  try {
    const hit = find((JSON.parse(definition) as { States?: Record<string, unknown> }).States);
    return hit === undefined ? "" : JSON.stringify(hit, null, 2);
  } catch {
    return "";
  }
}
