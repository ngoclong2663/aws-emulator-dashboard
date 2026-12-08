"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { apiHref, APIS_HREF, functionHref } from "../lib/apigateway";
import type { TApiKind } from "../types";

export const ROOT = { label: "API Gateway", href: APIS_HREF };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const GatewayNotice = () => (
  <ConsoleAlert>
    <span className="block max-w-[75ch]">
      AWS Emulator serves your APIs on its main port, under /_aws/execute-api/, and runs the Lambda functions behind them. Throttling, authorizers, API keys and usage plans answer as on AWS; where the emulator differs, the request panel says so.
    </span>
  </ConsoleAlert>
);

export const ApiLink = ({ kind, id, name }: { kind: TApiKind; id: string; name: string }) =>
  kind === "websocket" ? (
    <span className="break-all">{name}</span>
  ) : (
    <Link href={apiHref(kind, id)} className={`${linkClass} break-all`}>
      {name}
    </Link>
  );

export const FunctionLink = ({ name }: { name: string }) => (
  <Link href={functionHref(name)} className={`${linkClass} break-all`}>
    {name}
  </Link>
);

export const none = <span className="text-counter">-</span>;
export const mono = (text: string) => <span className="font-mono text-[13px] break-all">{text}</span>;

export const stamp = (iso: string | null) => (iso ? <span className="num">{new Date(iso).toLocaleString("en-US", { hour12: false })}</span> : none);

export const err = (message: string | undefined) => (message ? [{ message }] : []);

export function Refused({ problem, title }: { problem: string | null; title: string }) {
  return problem ? (
    <ConsoleAlert type="error" title={title}>
      {problem}
    </ConsoleAlert>
  ) : null;
}

type TextFieldProps = { id: string; label: string; value: string; onChange: (v: string) => void; issue?: string; hint?: string; numeric?: boolean; placeholder?: string; mono?: boolean };

export function TextField({ id, label, value, onChange, issue, hint, numeric, placeholder, mono: isMono }: TextFieldProps) {
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        autoComplete="off"
        spellCheck={false}
        inputMode={numeric ? "decimal" : undefined}
        className={numeric ? "num" : isMono ? "font-mono text-[13px]" : undefined}
        value={value}
        placeholder={placeholder}
        aria-invalid={Boolean(issue)}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      <FieldError errors={err(issue)} />
    </Field>
  );
}

/** Comma- or line-separated text as a list. */
export const listOf = (text: string) =>
  text
    .split(/[\n,]/)
    .map((v) => v.trim())
    .filter(Boolean);
