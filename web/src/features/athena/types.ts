export type { TCheck } from "@/features/cloudtrail/types";
import type { TCheck } from "@/features/cloudtrail/types";

export type TQueryState = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";

export type TQuerySummary = {
  id: string;
  sql: string;
  state: TQueryState;
  /** Why it failed or was cancelled. */
  reason: string | null;
  database: string | null;
  workgroup: string;
  submitted: string | null;
  completed: string | null;
  durationMs: number | null;
  /** Bytes scanned. */
  bytes: number;
  /** "DML", "DDL" or "UTILITY". */
  statementType: string | null;
  /** "SELECT", "CREATE_TABLE", … */
  subType: string | null;
};

export type TQueryPage = { queries: TQuerySummary[]; next: string | null };

export type TResultPage = { columns: { name: string; type: string }[]; rows: (string | null)[][]; next: string | null };

/** What the query would cost on AWS, at $5 per TB with a 10 MB minimum. */
export type TCost = { billedBytes: number; usd: number; minimum: boolean; free: boolean };

/** A table the query read, and how its layout affects the scan. */
export type TReadTable = { database: string; name: string; format: string; compressed: boolean; partitionKeys: string[]; filtered: boolean };

export type TQuery = TQuerySummary & {
  outputLocation: string | null;
  errorCategory: number | null;
  errorType: number | null;
  cost: TCost;
  tables: TReadTable[];
  verdict: string;
  checks: TCheck[];
  results: TResultPage | null;
};

export type TWorkgroup = {
  name: string;
  state: string;
  description: string | null;
  outputLocation: string | null;
  enforce: boolean;
  /** Bytes a query may scan, or null for no limit. */
  cutoff: number | null;
  engine: string | null;
  created: string | null;
  /** Result files under the output location, and objects in its bucket (of 1,000). */
  resultFiles: number | null;
  bucketObjects: number | null;
};

export type TSavedQuery = { id: string; name: string; description: string | null; database: string; sql: string; workgroup: string };
