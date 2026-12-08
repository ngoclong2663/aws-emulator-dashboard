import "server-only";

import {
  BatchGetQueryExecutionCommand,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  ListQueryExecutionsCommand,
  StartQueryExecutionCommand,
  StopQueryExecutionCommand,
  type QueryExecution,
} from "@aws-sdk/client-athena";
import { GetTableCommand } from "@aws-sdk/client-glue";

import { bytesText, MIN_BILLED_BYTES, PRICE_PER_TB, usdText } from "@/features/athena/lib/athena";
import type { TQueryBody } from "@/features/athena/schemas/athena-schemas";
import type { TCheck, TCost, TQuery, TQueryPage, TQueryState, TQuerySummary, TReadTable, TResultPage } from "@/features/athena/types";
import { getClients } from "@/server/emulator/clients";
import { formatOf, getCatalog } from "@/server/glue/catalog";

import { athena, check, iso } from "./shared";
import { filtersOn, tablesRead } from "./sql";

const PAGE_ROWS = 500;
const DONE: TQueryState[] = ["SUCCEEDED", "FAILED", "CANCELLED"];

export const summaryOf = (q: QueryExecution): TQuerySummary => {
  const submitted = q.Status?.SubmissionDateTime ?? null;
  const completed = q.Status?.CompletionDateTime ?? null;
  return {
    id: q.QueryExecutionId ?? "",
    sql: q.Query ?? "",
    state: (q.Status?.State ?? "QUEUED") as TQueryState,
    reason: q.Status?.StateChangeReason || null,
    database: q.QueryExecutionContext?.Database || null,
    workgroup: q.WorkGroup ?? "primary",
    submitted: iso(submitted),
    completed: iso(completed),
    durationMs: submitted && completed ? completed.getTime() - submitted.getTime() : null,
    bytes: q.Statistics?.DataScannedInBytes ?? 0,
    statementType: q.StatementType ?? null,
    subType: q.SubstatementType ?? null,
  };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Starts a query and waits up to 20 seconds for it to end; the emulator answers within a second or two. */
export async function startQuery(b: TQueryBody): Promise<{ id: string; state: TQueryState }> {
  const { athena: client } = await getClients();
  const started = await athena(
    () =>
      client.send(
        new StartQueryExecutionCommand({
          QueryString: b.sql,
          WorkGroup: b.workgroup,
          QueryExecutionContext: b.database ? { Database: b.database } : undefined,
          ResultConfiguration: b.outputLocation ? { OutputLocation: b.outputLocation } : undefined,
        }),
      ),
    true,
  );
  const id = started.QueryExecutionId ?? "";
  let state: TQueryState = "QUEUED";
  for (let i = 0; i < 80; i++) {
    const q = await athena(() => client.send(new GetQueryExecutionCommand({ QueryExecutionId: id })));
    state = (q.QueryExecution?.Status?.State ?? "QUEUED") as TQueryState;
    if (DONE.includes(state)) break;
    await sleep(250);
  }
  return { id, state };
}

export async function stopQuery(id: string): Promise<void> {
  const { athena: client } = await getClients();
  await athena(() => client.send(new StopQueryExecutionCommand({ QueryExecutionId: id })));
}

export async function listQueries(workgroup: string, next: string): Promise<TQueryPage> {
  const { athena: client } = await getClients();
  const page = await athena(() => client.send(new ListQueryExecutionsCommand({ WorkGroup: workgroup || undefined, MaxResults: 50, NextToken: next || undefined })));
  const ids = page.QueryExecutionIds ?? [];
  const found = ids.length ? ((await athena(() => client.send(new BatchGetQueryExecutionCommand({ QueryExecutionIds: ids })))).QueryExecutions ?? []) : [];
  const queries = found.map(summaryOf).sort((a, b) => (b.submitted ?? "").localeCompare(a.submitted ?? ""));
  return { queries, next: page.NextToken ?? null };
}

export function costOf(bytes: number, statementType: string | null, state: TQueryState): TCost {
  if (state !== "SUCCEEDED" || statementType === "DDL" || statementType === "UTILITY") return { billedBytes: 0, usd: 0, minimum: false, free: true };
  const mb = 1024 * 1024;
  const billedBytes = Math.max(MIN_BILLED_BYTES, Math.ceil(bytes / mb) * mb);
  return { billedBytes, usd: (billedBytes / 1024 ** 4) * PRICE_PER_TB, minimum: billedBytes === MIN_BILLED_BYTES, free: false };
}

async function resultsOf(id: string, next: string): Promise<TResultPage | null> {
  const { athena: client } = await getClients();
  try {
    const r = await client.send(new GetQueryResultsCommand({ QueryExecutionId: id, MaxResults: next ? PAGE_ROWS : PAGE_ROWS + 1, NextToken: next || undefined }));
    const columns = (r.ResultSet?.ResultSetMetadata?.ColumnInfo ?? []).map((c) => ({ name: c.Label ?? c.Name ?? "", type: c.Type ?? "" }));
    let rows = (r.ResultSet?.Rows ?? []).map((row) => (row.Data ?? []).map((d) => d.VarCharValue ?? null));
    // A SELECT's first page starts with the column names.
    if (!next && rows.length && columns.length && rows[0].every((v, i) => v === columns[i]?.name)) rows = rows.slice(1);
    return { columns, rows, next: r.NextToken ?? null };
  } catch {
    return null;
  }
}

/** How each table the query read affects what it scanned. */
async function readTables(q: TQuerySummary): Promise<TReadTable[]> {
  if (q.statementType !== "DML") return [];
  const { glue } = await getClients();
  const refs = tablesRead(q.sql, q.database ?? "");
  const out: TReadTable[] = [];
  for (const ref of refs.slice(0, 8)) {
    try {
      const t = (await glue.send(new GetTableCommand({ DatabaseName: ref.database, Name: ref.name }))).Table;
      if (!t) continue;
      const format = formatOf(t);
      const keys = (t.PartitionKeys ?? []).map((k) => k.Name ?? "");
      const compressed = format === "Parquet" || format === "ORC" || Boolean(t.StorageDescriptor?.Compressed) || /\.(gz|bz2|zst|snappy)$/i.test(t.StorageDescriptor?.Location ?? "");
      out.push({ database: ref.database, name: ref.name, format, compressed, partitionKeys: keys, filtered: keys.length > 0 && filtersOn(q.sql, keys) });
    } catch {
      // Not a catalog table (a CTE or a subquery alias).
    }
  }
  return out;
}

/** Why a query failed, in the console's words, with what exists instead. */
async function failureOf(q: TQuerySummary): Promise<{ verdict: string; checks: TCheck[] }> {
  const reason = q.reason ?? "The query failed.";
  const checks: TCheck[] = [check("Error", "fail", reason)];
  const notFound = reason.match(/TABLE_NOT_FOUND: .*Table '(?:[^.']+\.)?([^.']+)\.([^.']+)' does not exist/);
  if (notFound) {
    const [, db, table] = notFound;
    const catalog = await getCatalog();
    const elsewhere = catalog.databases.filter((d) => d.tables.some((t) => t.name === table)).map((d) => d.name);
    const here = catalog.databases.find((d) => d.name === db);
    if (elsewhere.length) {
      const text = `Database ${db} has no table ${table}: it's in ${elsewhere.join(", ")}. Write ${elsewhere[0]}.${table}, or pick ${elsewhere[0]} as the database.`;
      checks.push(check("Table", "fail", text));
      return { verdict: text, checks };
    }
    const text = here
      ? `No database has a table ${table}. Tables in ${db}: ${here.tables.map((t) => t.name).join(", ") || "none"}.`
      : `There is no database ${db}${catalog.databases.length ? `; the databases are ${catalog.databases.map((d) => d.name).join(", ")}` : ""}.`;
    checks.push(check("Table", "fail", text));
    return { verdict: text, checks };
  }
  const noColumn = reason.match(/COLUMN_NOT_FOUND: .*Column '([^']+)' cannot be resolved/);
  if (noColumn) {
    const { glue } = await getClients();
    const lists: string[] = [];
    for (const ref of tablesRead(q.sql, q.database ?? "").slice(0, 5)) {
      try {
        const t = (await glue.send(new GetTableCommand({ DatabaseName: ref.database, Name: ref.name }))).Table;
        const cols = [...(t?.StorageDescriptor?.Columns ?? []), ...(t?.PartitionKeys ?? [])].map((c) => c.Name).join(", ");
        lists.push(`${ref.name} (${cols})`);
      } catch {
        // skip
      }
    }
    const text = `No table this query reads has a column ${noColumn[1]}.${lists.length ? ` Columns: ${lists.join("; ")}.` : ""}`;
    checks.push(check("Column", "fail", text));
    return { verdict: text, checks };
  }
  if (/exceeded the 10000 rows/.test(reason)) {
    const text = "The result has more than 10,000 rows, which is all the emulator keeps for one query (AWS has no such limit). Aggregate, filter or add LIMIT, or test this on AWS.";
    checks.push(check("Emulator", "fail", text));
    return { verdict: text, checks };
  }
  if (/AlreadyExistsException|already exist/i.test(reason)) {
    const text = "A table with that name already exists. Drop it first (DROP TABLE), or pick another name.";
    checks.push(check("Table", "fail", text));
    return { verdict: text, checks };
  }
  if (/syntax error|near "/i.test(reason)) {
    const partition = /ADD\s+PARTITION/i.test(q.sql);
    const text = partition
      ? "The emulator's engine (SQLite underneath) can't run ALTER TABLE … ADD PARTITION; Athena would. Load the partitions with MSCK REPAIR TABLE (Load partitions on the table's page) instead."
      : "The emulator's engine (SQLite underneath) can't run this statement; Athena may. Test it on AWS, or write it another way.";
    checks.push(check("Emulator", "fail", text));
    return { verdict: text, checks };
  }
  return { verdict: `Failed: ${reason}`, checks };
}

function successChecks(q: TQuerySummary, cost: TCost, tables: TReadTable[], results: TResultPage | null): { verdict: string; checks: TCheck[] } {
  const checks: TCheck[] = [];
  const secs = q.durationMs !== null ? ` in ${(q.durationMs / 1000).toFixed(1)} s` : "";
  if (q.statementType === "DDL") {
    checks.push(check("Cost on AWS", "pass", "Free: Athena doesn't charge for DDL statements (CREATE, DROP, ALTER, MSCK REPAIR TABLE)."));
    return { verdict: `Succeeded${secs}: ${q.subType ? q.subType.replace(/_/g, " ").toLowerCase() : "statement"} done.`, checks };
  }
  if (q.statementType === "UTILITY") {
    checks.push(check("Cost on AWS", "pass", "Free: SHOW, DESCRIBE and EXPLAIN scan no data."));
    return { verdict: `Succeeded${secs}.`, checks };
  }
  const rows = results ? `${results.rows.length.toLocaleString("en-US")}${results.next ? "+" : ""} ${results.rows.length === 1 && !results.next ? "row" : "rows"}` : "no rows read";
  checks.push(check("Scanned", "info", `${bytesText(q.bytes)} read from S3.`));
  checks.push(
    check(
      "Cost on AWS",
      "info",
      cost.minimum
        ? `${usdText(cost.usd)}: billed as 10 MB, the minimum per query, although it scanned ${bytesText(q.bytes)}. At $5 per TB.`
        : `${usdText(cost.usd)}: ${bytesText(cost.billedBytes)} billed (rounded up to the megabyte) at $5 per TB.`,
    ),
  );
  for (const t of tables) {
    const label = `${t.database}.${t.name}`;
    if (t.format === "CSV" || t.format === "JSON") {
      checks.push(
        check(
          "Format",
          "info",
          `${label} is ${t.format}${t.compressed ? ", compressed" : ""}: read whole, every column. As Parquet, a query reads only the columns it uses${t.compressed ? "" : ", and gzip alone would scan about a third"}.`,
        ),
      );
    } else if (t.format === "Parquet" || t.format === "ORC") {
      checks.push(check("Format", "pass", `${label} is ${t.format}: the query read only the columns it uses.`));
    }
    if (t.partitionKeys.length)
      checks.push(
        t.filtered
          ? check("Partitions", "pass", `The query filters on ${t.partitionKeys.join(", ")}, the partition key of ${label}: it read only the matching folders.`)
          : check("Partitions", "info", `${label} is partitioned by ${t.partitionKeys.join(", ")}, but the query doesn't filter on it: it read every partition.`),
      );
  }
  return { verdict: `Succeeded${secs}: ${rows}, ${bytesText(q.bytes)} scanned. On AWS: ${usdText(cost.usd)}${cost.minimum ? " (the 10 MB minimum)" : ""}.`, checks };
}

export async function getQuery(id: string, next: string): Promise<TQuery> {
  const { athena: client } = await getClients();
  const q = (await athena(() => client.send(new GetQueryExecutionCommand({ QueryExecutionId: id })))).QueryExecution ?? {};
  const summary = summaryOf(q);
  const cost = costOf(summary.bytes, summary.statementType, summary.state);
  const results = summary.state === "SUCCEEDED" ? await resultsOf(id, next) : null;
  const tables = summary.state === "SUCCEEDED" ? await readTables(summary) : [];
  const explained =
    summary.state === "SUCCEEDED"
      ? successChecks(summary, cost, tables, results)
      : summary.state === "FAILED"
        ? await failureOf(summary)
        : summary.state === "CANCELLED"
          ? { verdict: `Cancelled: ${summary.reason ?? "stopped before it finished"}.`, checks: [check("Cost on AWS", "info", "On AWS, a cancelled query is billed for the data it scanned before it stopped.")] }
          : { verdict: "Running: choose Refresh in a moment.", checks: [] };
  return {
    ...summary,
    outputLocation: q.ResultConfiguration?.OutputLocation ?? null,
    errorCategory: q.Status?.AthenaError?.ErrorCategory ?? null,
    errorType: q.Status?.AthenaError?.ErrorType ?? null,
    cost,
    tables,
    verdict: explained.verdict,
    checks: explained.checks,
    results,
  };
}
