"use client";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { StatusIndicator, type TStatus } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { type TPreset, useSendRequest } from "../hooks/use-send-request";
import { METHODS } from "../schemas/apigateway-schemas";
import type { TCheckResult, TRequestResult } from "../types";
import { err } from "./parts";

const replyType = (status: number): TStatus => (status >= 500 ? "error" : status >= 400 ? "warning" : "success");
const CHECK_TYPES: Record<TCheckResult, TStatus> = { pass: "success", fail: "error", info: "info", skip: "stopped" };
const CHECK_WORDS: Record<TCheckResult, string> = { pass: "Passed", fail: "Failed", info: "Note", skip: "Skipped" };

/** Pretty-prints a JSON body; anything else as it came. */
function bodyText(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

function Reply({ r }: { r: TRequestResult & { method: string } }) {
  const path = r.url.replace(/^https:\/\/[^/]+/, "");
  return (
    <li className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-[13px] font-bold break-all">
          {r.method} {path}
        </span>
        <StatusIndicator type={replyType(r.status)}>{r.status}</StatusIndicator>
        <span className="num text-sm text-counter">{r.ms.toLocaleString("en-US")} ms</span>
      </div>
      <p className="font-bold">{r.verdict}</p>
      <ol aria-label={`Checks for ${r.method} ${path}`} className="flex flex-col gap-1.5 text-sm">
        {r.checks.map((c, i) => (
          <li key={`${c.step}-${i}`} className="grid grid-cols-[8.5rem_1fr] gap-x-3 max-sm:grid-cols-1">
            <StatusIndicator type={CHECK_TYPES[c.result]} className="self-start">
              <span className="sr-only">{CHECK_WORDS[c.result]}: </span>
              {c.step}
            </StatusIndicator>
            <span>{c.text}</span>
          </li>
        ))}
      </ol>
      {r.log.length ? (
        <pre aria-label="Function log" className="max-h-56 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
          {r.log.join("\n")}
        </pre>
      ) : null}
      <details className="text-sm">
        <summary className="cursor-pointer font-bold text-link">
          Headers and body{r.truncated ? " (the body is cut at 32 KB)" : ""}
        </summary>
        <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 font-mono text-[13px]">
          {r.headers.map((h, i) => (
            <div key={`${h.name}-${i}`} className="contents">
              <dt className="text-counter">{h.name}</dt>
              <dd className="break-all">{h.value}</dd>
            </div>
          ))}
        </dl>
        {r.body ? <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">{bodyText(r.body)}</pre> : null}
      </details>
    </li>
  );
}

type RequestPanelProps = {
  id: string;
  kind: "http" | "rest";
  stages: string[];
  presets: TPreset[];
  /** The stage's URL, for the description. */
  urlOf: (stage: string) => string;
};

export function RequestPanel({ id, kind, stages, presets, urlOf }: RequestPanelProps) {
  const r = useSendRequest(id, kind, stages[0] ?? (kind === "http" ? "$default" : ""), presets[0] ?? null);
  const withBody = !["GET", "HEAD", "OPTIONS"].includes(r.method);
  return (
    <ConsoleContainer title="Send a request" description={kind === "rest" ? "The console sends it to the API on the emulator, then says what decided the answer: the method, the resource policy, the API key and its plan, throttling, the authorizer and the integration." : "The console sends it to the API on the emulator, then says what decided the answer: the route, the authorizer, throttling, the integration and the function."}>
      {stages.length ? (
        <form onSubmit={r.send} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-[minmax(8rem,12rem)_minmax(7rem,9rem)_1fr]">
            <Field>
              <FieldLabel>Stage</FieldLabel>
              <ConsoleSelect label="Stage" value={r.stage} onChange={r.setStage} options={stages.map((s) => ({ value: s, label: s }))} />
            </Field>
            <Field>
              <FieldLabel>Method</FieldLabel>
              <ConsoleSelect label="Method" value={r.method} onChange={r.setMethod} options={METHODS.map((m) => ({ value: m, label: m }))} />
            </Field>
            <Field data-invalid={Boolean(r.issues.path)}>
              <FieldLabel htmlFor="request-path">Path</FieldLabel>
              <Input id="request-path" autoComplete="off" spellCheck={false} className="font-mono text-[13px]" value={r.path} aria-invalid={Boolean(r.issues.path)} onChange={(e) => r.setPath(e.target.value)} />
              <FieldDescription className="break-all">
                After {urlOf(r.stage)}
              </FieldDescription>
              <FieldError errors={err(r.issues.path)} />
            </Field>
          </div>
          {presets.length ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-counter">Fill from:</span>
              {presets.slice(0, 12).map((p) => (
                <ConsoleButton key={p.label} type="button" variant="normal" onClick={() => r.applyPreset(p)}>
                  {p.label}
                </ConsoleButton>
              ))}
            </div>
          ) : null}
          <div className="grid gap-4 md:grid-cols-2">
            <Field data-invalid={Boolean(r.issues.query)}>
              <FieldLabel htmlFor="request-query">Query string (optional)</FieldLabel>
              <Input id="request-query" autoComplete="off" spellCheck={false} className="font-mono text-[13px]" placeholder="color=red&size=2" value={r.query} aria-invalid={Boolean(r.issues.query)} onChange={(e) => r.setQuery(e.target.value)} />
              <FieldError errors={err(r.issues.query)} />
            </Field>
            <Field data-invalid={Boolean(r.issues.headers)}>
              <FieldLabel htmlFor="request-headers">Headers (optional)</FieldLabel>
              <Textarea
                id="request-headers"
                rows={3}
                spellCheck={false}
                className="font-mono text-[13px]"
                placeholder={"Authorization: Bearer eyJ…\nx-api-key: …\nOrigin: https://app.example"}
                value={r.headers}
                aria-invalid={Boolean(r.issues.headers)}
                onChange={(e) => r.setHeaders(e.target.value)}
              />
              <FieldDescription>One header per line, as Name: value. Sent to the emulator only, and not kept.</FieldDescription>
              <FieldError errors={err(r.issues.headers)} />
            </Field>
          </div>
          {withBody ? (
            <Field data-invalid={Boolean(r.issues.body)}>
              <FieldLabel htmlFor="request-body">Body (optional)</FieldLabel>
              <Textarea id="request-body" rows={3} spellCheck={false} className="font-mono text-[13px]" value={r.body} aria-invalid={Boolean(r.issues.body)} onChange={(e) => r.setBody(e.target.value)} />
              <FieldError errors={err(r.issues.body)} />
            </Field>
          ) : null}
          <div>
            <ConsoleButton type="submit" variant="primary" disabled={r.pending}>
              {r.pending ? "Sending…" : "Send request"}
            </ConsoleButton>
          </div>
          {r.error ? (
            <ConsoleAlert type="error" title="The request failed">
              {r.error}
            </ConsoleAlert>
          ) : null}
          {r.replies.length ? (
            <ul aria-label="Replies" aria-live="polite" className="flex flex-col gap-4">
              {r.replies.map((reply) => (
                <Reply key={reply.at} r={reply} />
              ))}
            </ul>
          ) : null}
        </form>
      ) : (
        <p>{kind === "rest" ? "The API has no stage yet: deploy it to one, then send requests to it." : "The API has no stage yet: create one, then send requests to it."}</p>
      )}
    </ConsoleContainer>
  );
}
