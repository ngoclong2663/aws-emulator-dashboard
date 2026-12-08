"use client";

import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { JsonBlock } from "@/features/iam/components/JsonBlock";

import { useEvent } from "../hooks/use-cloudtrail";
import { EVENTS_HREF } from "../lib/cloudtrail";
import type { TEvent } from "../types";
import { CheckList, linkClass, mono, none, Result, ROOT, stamp, TrailNotice } from "./parts";

function Details({ e }: { e: TEvent }) {
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "Time", value: stamp(e.time) },
          { label: "Event name", value: mono(e.name) },
          { label: "Event source", value: mono(e.source) },
          { label: "Region", value: e.region || none },
          {
            label: "User",
            value: e.userHref ? (
              <Link href={e.userHref} className={linkClass}>
                {e.user}
              </Link>
            ) : e.internal ? (
              "The emulator itself"
            ) : (
              e.user
            ),
          },
          { label: "Identity type", value: e.userType || none },
          { label: "Principal", value: e.principal ? mono(e.principal) : none },
          { label: "Access key", value: e.accessKeyId ? mono(e.accessKeyId) : none },
          { label: "Read only", value: e.readOnly ? "Yes" : "No" },
          { label: "Category", value: e.category },
          { label: "Result", value: <Result error={e.error} /> },
          { label: "Source IP", value: e.sourceIp ?? "Not recorded by the emulator" },
          { label: "User agent", value: e.userAgent ? <span className="text-sm break-all">{e.userAgent}</span> : none },
          { label: "Event ID", value: <CopyText value={e.id} label="event ID" /> },
        ]}
      />
    </ConsoleContainer>
  );
}

export function EventScreen({ id }: { id: string }) {
  const query = useEvent(id);
  const e = query.data;
  return (
    <DetailPage root={ROOT} section="Event history" sectionHref={EVENTS_HREF} name={e?.name ?? "Event"} noun="event" missingCode="EVENT_NOT_FOUND" notice={<TrailNotice />} query={query}>
      {e ? (
        <>
          <ConsoleContainer title="What happened">
            <div className="flex flex-col gap-3">
              <p aria-label="Verdict" className="max-w-[75ch] font-bold">
                {e.verdict}
              </p>
              {e.resource ? (
                <p className="text-sm">
                  {e.resource.type}:{" "}
                  {e.resource.href ? (
                    <Link href={e.resource.href} className={linkClass}>
                      {e.resource.name}
                    </Link>
                  ) : (
                    mono(e.resource.name)
                  )}
                </p>
              ) : null}
              <CheckList checks={e.checks} label="Checks for this event" />
            </div>
          </ConsoleContainer>
          <Details e={e} />
          {e.errorMessage ? (
            <ConsoleContainer title="Error">
              <p className="font-mono text-[13px] break-all">
                {e.error}: {e.errorMessage}
              </p>
            </ConsoleContainer>
          ) : null}
          <ConsoleContainer title="Request parameters" description="What the caller sent, as CloudTrail records it.">
            {e.requestParameters ? <JsonBlock text={e.requestParameters} label="Request parameters" /> : <p className="text-sm">None.</p>}
          </ConsoleContainer>
          <ConsoleContainer title="Response elements" description="What the service answered. CloudTrail leaves out large or secret parts.">
            {e.responseElements ? <JsonBlock text={e.responseElements} label="Response elements" /> : <p className="text-sm">None.</p>}
          </ConsoleContainer>
          <ConsoleContainer title="Event record" description="The whole record, as a trail writes it to its log files.">
            <JsonBlock text={e.raw} label="Event record" />
          </ConsoleContainer>
        </>
      ) : null}
    </DetailPage>
  );
}
