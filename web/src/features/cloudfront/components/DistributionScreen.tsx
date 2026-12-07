"use client";

import { useState } from "react";
import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { JsonBlock } from "@/features/iam/components/JsonBlock";

import { useDistribution } from "../hooks/use-cloudfront";
import { useInvalidationForm } from "../hooks/use-invalidation-form";
import { accessText, geoText, statusType } from "../lib/cloudfront";
import type { TBehavior, TDistributionDetails, TErrorResponse, TInvalidation, TOrigin } from "../types";
import { EditDistributionDialog } from "./EditDistributionDialog";
import { FunctionTestPanel } from "./FunctionTestPanel";
import { CloudFrontNotice, linkClass, ROOT } from "./parts";
import { RequestPanel } from "./RequestPanel";

const rate = (v: number | null) => (v === null ? "No data" : <span className="num">{v}%</span>);
const none = <span className="text-counter">-</span>;

function OriginsPanel({ d }: { d: TDistributionDetails }) {
  const fixes = d.originList.filter((o) => o.statement);
  return (
    <ConsoleContainer title={`Origins (${d.originList.length})`} description="Where CloudFront fetches what it hasn't cached. An S3 origin with an origin access control signs its requests, and the bucket policy decides.">
      <div className="flex flex-col gap-4">
        <SimpleTable<TOrigin>
          rows={d.originList}
          keyOf={(o) => o.id}
          empty="No origins."
          columns={[
            { header: "Origin ID", cell: (o) => <span className="font-bold">{o.id}</span> },
            {
              header: "Domain",
              cell: (o) =>
                o.bucket ? (
                  <span className="flex flex-col break-all">
                    <span className="text-xs text-counter">S3 bucket</span>
                    <Link href={`/s3/${encodeURIComponent(o.bucket)}`} className={linkClass}>
                      {o.bucket}
                    </Link>
                  </span>
                ) : (
                  <span className="font-mono text-[13px] break-all">{o.domain}</span>
                ),
            },
            { header: "Origin path", cell: (o) => o.path || none },
            { header: "Access control", cell: (o) => (o.oac ? `OAC ${o.oac.name || o.oac.id}` : o.oai ? "Legacy OAI" : o.kind === "s3" ? "None: anonymous" : none) },
            {
              header: "Bucket policy",
              cell: (o) => {
                const a = accessText(o);
                return a ? <StatusIndicator type={a.type}>{a.text}</StatusIndicator> : none;
              },
            },
          ]}
        />
        {fixes.map((o) => (
          <div key={o.id} className="flex flex-col gap-2">
            <p>
              The bucket {o.bucket} needs this statement in its policy before origin {o.id} can serve anything: <CopyText value={o.statement ?? ""} label={`statement for ${o.bucket}`} iconOnly />
            </p>
            <JsonBlock text={o.statement ?? ""} label={`Statement for ${o.bucket}`} />
          </div>
        ))}
        {d.groups.map((g) => (
          <ConsoleAlert key={g.id} type="info" title={`Origin group ${g.id}`}>
            Tries {g.members.join(", then ")} when the first answers {g.statusCodes.join(", ")}. The emulator answers 502 for an origin group.
          </ConsoleAlert>
        ))}
      </div>
    </ConsoleContainer>
  );
}

function BehaviorsPanel({ d }: { d: TDistributionDetails }) {
  return (
    <ConsoleContainer title={`Behaviours (${d.behaviors.length})`} description="CloudFront takes the first pattern that matches the path, in this order; the default (*) catches the rest.">
      <SimpleTable<TBehavior>
        rows={d.behaviors}
        keyOf={(b) => b.path ?? "*"}
        empty="No behaviours."
        columns={[
          { header: "Path pattern", cell: (b) => <span className="font-mono text-[13px]">{b.path ?? "Default (*)"}</span> },
          { header: "Origin or group", cell: (b) => b.origin },
          { header: "Viewer protocol", cell: (b) => b.viewerProtocol },
          { header: "Cache policy", cell: (b) => b.cachePolicy },
          { header: "Functions", cell: (b) => (b.functions.length || b.lambdas.length ? [...b.functions.map((f) => `${f.name} (${f.event})`), ...b.lambdas.map((l) => `Lambda@Edge ${l.arn.split(":").at(-2) ?? ""} (${l.event})`)].join(", ") : none) },
          { header: "Signed URLs", cell: (b) => (b.keyGroups.length ? `Required: ${b.keyGroups.join(", ")}` : none) },
        ]}
      />
    </ConsoleContainer>
  );
}

function ErrorsPanel({ errors }: { errors: TErrorResponse[] }) {
  if (!errors.length) return null;
  return (
    <ConsoleContainer title="Custom error responses" description="On AWS, an error from the origin is replaced with this page. The emulator returns the origin's error as it is.">
      <SimpleTable<TErrorResponse>
        rows={errors}
        keyOf={(e) => String(e.code)}
        empty="None."
        columns={[
          { header: "Origin error", cell: (e) => e.code },
          { header: "Page", cell: (e) => e.page ?? none },
          { header: "Viewer gets", cell: (e) => e.responseCode ?? none },
          { header: "Cached for", numeric: true, cell: (e) => (e.ttl === null ? "-" : `${e.ttl} s`) },
        ]}
      />
    </ConsoleContainer>
  );
}

function InvalidationsPanel({ d }: { d: TDistributionDetails }) {
  const f = useInvalidationForm(d.id);
  return (
    <ConsoleContainer title="Invalidations" description="Removes copies from every edge before they expire, so the next request is a Miss. The first 1,000 paths a month cost nothing; /* counts as one.">
      <div className="flex flex-col gap-4">
        <form onSubmit={f.submit} noValidate className="flex flex-col gap-3 lg:flex-row lg:items-start">
          <Field data-invalid={Boolean(f.errors.paths)} className="lg:max-w-xl">
            <FieldLabel htmlFor="invalidation-paths">Paths</FieldLabel>
            <Textarea id="invalidation-paths" spellCheck={false} className="h-16 resize-y rounded-lg border-control font-mono text-[13px] leading-5" aria-invalid={Boolean(f.errors.paths)} {...f.form.register("paths")} />
            <FieldDescription>One a line, such as /index.html or /images/*. Up to 15 here.</FieldDescription>
            <FieldError errors={[f.errors.paths]} />
          </Field>
          <div className="lg:pt-6">
            <ConsoleButton type="submit" disabled={f.pending}>
              {f.pending ? "Creating…" : "Create invalidation"}
            </ConsoleButton>
          </div>
        </form>
        <SimpleTable<TInvalidation>
          rows={d.invalidations}
          keyOf={(i) => i.id}
          empty="No invalidations."
          columns={[
            { header: "Invalidation ID", cell: (i) => <span className="font-mono text-[13px]">{i.id}</span> },
            { header: "Status", cell: (i) => <StatusIndicator type={i.status === "Completed" ? "success" : "pending"}>{i.status}</StatusIndicator> },
            { header: "Created", cell: (i) => <span className="num">{i.createdAt ? new Date(i.createdAt).toLocaleString("en-US", { hour12: false }) : "-"}</span> },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

export function DistributionScreen({ id }: { id: string }) {
  const query = useDistribution(id);
  const [editing, setEditing] = useState(false);
  const d = query.data;
  const functions = d ? [...new Set(d.behaviors.flatMap((b) => b.functions.map((f) => f.name)))].sort() : [];
  return (
    <DetailPage
      root={ROOT}
      section="Distributions"
      sectionHref="/cloudfront"
      name={d?.name || id || "Distribution"}
      noun="distribution"
      missingCode="DISTRIBUTION_NOT_FOUND"
      notice={<CloudFrontNotice />}
      query={query}
      actions={d ? <ConsoleButton onClick={() => setEditing(true)}>Edit</ConsoleButton> : null}
    >
      {d ? (
        <>
          {!d.enabled ? <ConsoleAlert type="warning" title="This distribution is disabled">CloudFront answers 403 to every request until it is enabled again.</ConsoleAlert> : null}
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Status", value: <StatusIndicator type={statusType(d.status)}>{d.status}</StatusIndicator> },
                { label: "State", value: d.enabled ? "Enabled" : "Disabled" },
                {
                  label: "Domain name",
                  value: (
                    <span className="flex flex-col">
                      <CopyText value={d.domain} label="distribution domain name" />
                      <span className="text-xs text-counter">Answers inside the emulator&apos;s container only.</span>
                    </span>
                  ),
                },
                { label: "Default root object", value: d.defaultRoot || "None" },
                { label: "Geographic restriction", value: geoText(d.geo) },
                { label: "Price class", value: d.priceClass || "-" },
                { label: "Alternate domain names", value: d.aliases.length ? d.aliases.join(", ") : "None" },
                { label: "Requests, last hour", value: d.metrics.requests === null ? "No data" : <span className="num">{d.metrics.requests.toLocaleString("en-US")}</span> },
                { label: "4xx error rate, last hour", value: rate(d.metrics.errorRate4xx) },
                { label: "5xx error rate, last hour", value: rate(d.metrics.errorRate5xx) },
                { label: "Description", value: d.comment || "-" },
                { label: "ARN", value: <CopyText value={d.arn} label="distribution ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <RequestPanel id={d.id} defaultRoot={d.defaultRoot} />
          <OriginsPanel d={d} />
          <BehaviorsPanel d={d} />
          {functions.length ? <FunctionTestPanel names={functions} /> : null}
          <InvalidationsPanel d={d} />
          <ErrorsPanel errors={d.errors} />
          <PairsPanel title="Tags" pairs={d.tags} empty="No tags." />
          {editing ? <EditDistributionDialog d={d} onClose={() => setEditing(false)} /> : null}
        </>
      ) : null}
    </DetailPage>
  );
}
