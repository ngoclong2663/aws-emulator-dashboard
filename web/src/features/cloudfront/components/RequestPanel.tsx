"use client";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { type TUnreachable, useRequest } from "../hooks/use-request";
import { cacheOf, replyType } from "../lib/cloudfront";
import type { TRequestResult } from "../types";

const HEADER_ORDER = ["x-cache", "content-type", "content-length", "location", "age"];

function Reply({ r }: { r: TRequestResult }) {
  const cache = cacheOf(r.headers);
  const headers = HEADER_ORDER.filter((h) => r.headers[h] !== undefined);
  const path = r.url.replace(/^https:\/\/[^/]+/, "");
  return (
    <li className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-[13px] font-bold break-all">GET {path}</span>
        <StatusIndicator type={replyType(r.status)}>
          {r.status} {r.statusText}
        </StatusIndicator>
        {cache ? <span className="text-sm text-counter">X-Cache: {cache}</span> : null}
      </div>
      <ul aria-label={`Why GET ${path} got ${r.status}`} className="flex list-disc flex-col gap-1 pl-5 text-sm">
        {r.explain.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
      <details className="text-sm">
        <summary className="cursor-pointer font-bold text-link">Headers and body ({r.bytes.toLocaleString("en-US")} bytes)</summary>
        <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 font-mono text-[13px]">
          {headers.map((h) => (
            <div key={h} className="contents">
              <dt className="text-counter">{h}</dt>
              <dd className="break-all">{r.headers[h]}</dd>
            </div>
          ))}
        </dl>
        {r.body ? <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">{r.body}</pre> : null}
      </details>
    </li>
  );
}

function Unreachable({ u }: { u: TUnreachable }) {
  return (
    <ConsoleAlert type="info" title="Run this request inside the emulator's container">
      <div className="flex flex-col gap-2">
        <p>
          {u.message} <CopyText value={u.command} label="command" iconOnly />
        </p>
        <pre aria-label="Command" className="overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
          {u.command}
        </pre>
        <p className="text-sm">X-Cache in the reply tells Hit from Miss; a 403 body names the reason.</p>
      </div>
    </ConsoleAlert>
  );
}

export function RequestPanel({ id, defaultRoot }: { id: string; defaultRoot: string }) {
  const r = useRequest(id, defaultRoot);
  return (
    <ConsoleContainer title="Send a request" description="A GET through the distribution, as a viewer sends it, and why the reply is what it is.">
      <form onSubmit={r.send} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
          <Field data-invalid={Boolean(r.errors.path)} className="lg:max-w-xl">
            <FieldLabel htmlFor="request-path">Path</FieldLabel>
            <Input id="request-path" autoComplete="off" spellCheck={false} aria-invalid={Boolean(r.errors.path)} {...r.form.register("path")} />
            <FieldDescription>With a query string if you like, such as a signed URL&apos;s ?Expires=…&amp;Signature=…&amp;Key-Pair-Id=…</FieldDescription>
            <FieldError errors={[r.errors.path]} />
          </Field>
          <div className="lg:pt-6">
            <ConsoleButton type="submit" variant="primary" disabled={r.isSubmitting}>
              {r.isSubmitting ? "Sending…" : "Send request"}
            </ConsoleButton>
          </div>
        </div>
        {r.unreachable ? <Unreachable u={r.unreachable} /> : null}
        {r.error ? (
          <ConsoleAlert type="error" title="The request failed">
            {r.error}
          </ConsoleAlert>
        ) : null}
        {r.replies.length ? (
          <ul aria-label="Replies" aria-live="polite" className="flex flex-col gap-3">
            {r.replies.map((reply) => (
              <Reply key={reply.at} r={reply} />
            ))}
          </ul>
        ) : null}
      </form>
    </ConsoleContainer>
  );
}
