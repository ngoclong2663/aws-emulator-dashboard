"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator, type TStatus } from "@/components/console/StatusIndicator";

import { EDITOR_HREF, queryHref } from "../lib/athena";
import type { TQueryState } from "../types";

export { CheckList, linkClass, mono, none, stamp, Toggle } from "@/features/stepfunctions/components/parts";

export const ROOT = { label: "Athena", href: EDITOR_HREF };

export const AthenaNotice = () => (
  <ConsoleAlert>
    <span className="block max-w-[75ch]">
      AWS Emulator runs Athena queries on files in its S3, with the Data Catalog Glue keeps. Its engine isn&apos;t Trino: most SELECT, CTAS and UNLOAD statements give the same rows, but some statements (ALTER TABLE … ADD PARTITION) fail. It keeps at most 10,000 result rows per query, and each query&apos;s result files count against the bucket&apos;s 1,000 objects.
    </span>
  </ConsoleAlert>
);

const STATE_TYPES: Record<TQueryState, TStatus> = { QUEUED: "pending", RUNNING: "pending", SUCCEEDED: "success", FAILED: "error", CANCELLED: "stopped" };
const STATE_LABELS: Record<TQueryState, string> = { QUEUED: "Queued", RUNNING: "Running", SUCCEEDED: "Completed", FAILED: "Failed", CANCELLED: "Cancelled" };

export const QueryState = ({ state }: { state: TQueryState }) => <StatusIndicator type={STATE_TYPES[state]}>{STATE_LABELS[state]}</StatusIndicator>;

export const QueryLink = ({ id }: { id: string }) => (
  <Link href={queryHref(id)} className="font-mono text-[13px] font-bold break-all text-link hover:text-link-hover hover:underline">
    {id.slice(0, 8)}
  </Link>
);

/** The SQL on one line, cut short. */
export const sqlLine = (sql: string, max = 90) => {
  const line = sql.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
};

export const secondsText = (ms: number | null) => (ms === null ? "-" : `${(ms / 1000).toFixed(1)} s`);
