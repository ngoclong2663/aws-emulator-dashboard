"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { s3Href } from "@/features/glue/lib/glue";
import { JsonBlock } from "@/features/iam/components/JsonBlock";

import { useQueryExecution } from "../hooks/use-athena";
import { bytesText, editorHref, HISTORY_HREF, usdText } from "../lib/athena";
import type { TQuery } from "../types";
import { AthenaNotice, linkClass, mono, none, QueryState, ROOT, secondsText, stamp } from "./parts";
import { QueryResult } from "./QueryResult";

function DetailsPanel({ q }: { q: TQuery }) {
  const href = s3Href(q.outputLocation);
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "Status", value: <QueryState state={q.state} /> },
          { label: "Workgroup", value: q.workgroup },
          { label: "Database", value: q.database ?? none },
          { label: "Statement", value: q.statementType ? `${q.statementType}${q.subType ? `, ${q.subType.replace(/_/g, " ").toLowerCase()}` : ""}` : none },
          { label: "Submitted", value: stamp(q.submitted) },
          { label: "Completed", value: stamp(q.completed) },
          { label: "Run time", value: secondsText(q.durationMs) },
          { label: "Data scanned", value: bytesText(q.bytes) },
          { label: "Cost on AWS", value: q.cost.free ? "Free" : `${usdText(q.cost.usd)} (${bytesText(q.cost.billedBytes)} billed)` },
          {
            label: "Result file",
            value:
              q.outputLocation && href ? (
                <Link href={href} className={`${linkClass} font-mono text-[13px] font-normal break-all`}>
                  {q.outputLocation}
                </Link>
              ) : (
                none
              ),
          },
          { label: "Error type", value: q.errorType !== null ? mono(`${q.errorCategory ?? "-"} / ${q.errorType}`) : none },
          { label: "Query ID", value: mono(q.id) },
        ]}
      />
    </ConsoleContainer>
  );
}

export function QueryScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useQueryExecution(id);
  const q = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Recent queries"
      sectionHref={HISTORY_HREF}
      name={id.slice(0, 8) || "Query"}
      noun="query"
      missingCode="QUERY_NOT_FOUND"
      notice={<AthenaNotice />}
      query={query}
      actions={
        q ? (
          <ConsoleButton variant="primary" onClick={() => router.push(editorHref(q.sql, q.database ?? "", q.workgroup))}>
            Open in editor
          </ConsoleButton>
        ) : null
      }
    >
      {q ? (
        <>
          <QueryResult key={q.id} id={q.id} showLink={false} />
          <ConsoleContainer title="SQL">
            <JsonBlock text={q.sql} label="SQL" />
          </ConsoleContainer>
          <DetailsPanel q={q} />
        </>
      ) : null}
    </DetailPage>
  );
}
