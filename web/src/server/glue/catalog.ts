import "server-only";

import { CreateDatabaseCommand, DeleteDatabaseCommand, DeleteTableCommand, GetDatabasesCommand, GetPartitionsCommand, GetTableCommand, GetTablesCommand, type Column, type Table } from "@aws-sdk/client-glue";
import { GetObjectCommand, ListObjectsV2Command, type _Object } from "@aws-sdk/client-s3";

import type { TDatabaseBody } from "@/features/glue/schemas/glue-schemas";
import { splitS3 } from "@/features/glue/lib/glue";
import type { TCatalog, TCheck, TColumn, TDatabase, TPartition, TTable, TTableFile, TTableFormat, TTableSummary } from "@/features/glue/types";
import { getClients } from "@/server/emulator/clients";

import { check, glue, iso } from "./shared";

export const BUCKET_OBJECT_LIMIT = 1000;
const COMPRESSED = /\.(gz|gzip|bz2|zst|snappy|lz4|deflate)$/i;

const columnOf = (c: Column): TColumn => ({ name: c.Name ?? "", type: c.Type ?? "", comment: c.Comment ?? null });

export function formatOf(t: Table): TTableFormat {
  if (t.TableType === "VIRTUAL_VIEW") return "View";
  const s = `${t.StorageDescriptor?.SerdeInfo?.SerializationLibrary ?? ""} ${t.StorageDescriptor?.InputFormat ?? ""} ${t.Parameters?.classification ?? ""}`.toLowerCase();
  if (s.includes("parquet")) return "Parquet";
  if (s.includes("orc")) return "ORC";
  if (s.includes("avro")) return "Avro";
  if (s.includes("json")) return "JSON";
  if (s.includes("lazysimpleserde") || s.includes("opencsvserde") || s.includes("csv") || s.includes("textinputformat")) return "CSV";
  return "Other";
}

export const summaryOf = (database: string, t: Table): TTableSummary => ({
  database,
  name: t.Name ?? "",
  type: t.TableType ?? "",
  format: formatOf(t),
  location: t.StorageDescriptor?.Location || null,
  columns: (t.StorageDescriptor?.Columns ?? []).map(columnOf),
  partitionKeys: (t.PartitionKeys ?? []).map(columnOf),
  created: iso(t.CreateTime),
});

export async function tablesOf(database: string): Promise<Table[]> {
  const { glue: client } = await getClients();
  const out: Table[] = [];
  let NextToken: string | undefined;
  do {
    const page = await glue(() => client.send(new GetTablesCommand({ DatabaseName: database, NextToken })));
    out.push(...(page.TableList ?? []));
    NextToken = page.NextToken;
  } while (NextToken);
  return out;
}

export async function getCatalog(): Promise<TCatalog> {
  const { glue: client } = await getClients();
  const dbs = [];
  let NextToken: string | undefined;
  do {
    const page = await glue(() => client.send(new GetDatabasesCommand({ NextToken })));
    dbs.push(...(page.DatabaseList ?? []));
    NextToken = page.NextToken;
  } while (NextToken);
  const databases: TDatabase[] = await Promise.all(
    dbs.map(async (d) => ({
      name: d.Name ?? "",
      description: d.Description || null,
      location: d.LocationUri || null,
      created: iso(d.CreateTime),
      tables: (await tablesOf(d.Name ?? ""))
        .map((t) => summaryOf(d.Name ?? "", t))
        .sort((a, b) => a.name.localeCompare(b.name)),
    })),
  );
  return { databases: databases.sort((a, b) => a.name.localeCompare(b.name)) };
}

async function objectsUnder(bucket: string, prefix: string, max: number): Promise<_Object[]> {
  const { s3 } = await getClients();
  const out: _Object[] = [];
  let ContinuationToken: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix || undefined, ContinuationToken }));
    out.push(...(page.Contents ?? []));
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (ContinuationToken && out.length < max);
  return out;
}

/** The first line of the first data file, to spot a header the table doesn't skip. */
async function firstLine(bucket: string, key: string): Promise<string | null> {
  const { s3 } = await getClients();
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: "bytes=0-1023" }));
    const text = (await r.Body?.transformToString()) ?? "";
    return text.split(/\r?\n/)[0] ?? null;
  } catch {
    return null;
  }
}

const bytes = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const sizeText = bytes;

const quote = (name: string) => `\`${name}\``;

/** A CREATE statement for the table, from its catalog entry. */
function ddlOf(database: string, t: Table, format: TTableFormat): string {
  if (format === "View") return `-- ${database}.${t.Name} is a view; the catalog doesn't keep its SQL in a form the console can show.`;
  const cols = (t.StorageDescriptor?.Columns ?? []).map((c) => `  ${quote(c.Name ?? "")} ${c.Type ?? "string"}`).join(",\n");
  const parts = (t.PartitionKeys ?? []).length ? `\nPARTITIONED BY (${(t.PartitionKeys ?? []).map((c) => `${quote(c.Name ?? "")} ${c.Type ?? "string"}`).join(", ")})` : "";
  const serde = t.StorageDescriptor?.SerdeInfo;
  const delim = serde?.Parameters?.["field.delim"];
  const row =
    format === "CSV" && serde?.SerializationLibrary?.includes("LazySimpleSerDe")
      ? `\nROW FORMAT DELIMITED FIELDS TERMINATED BY '${delim ?? ","}'`
      : format === "Parquet"
        ? "\nSTORED AS PARQUET"
        : format === "ORC"
          ? "\nSTORED AS ORC"
          : serde?.SerializationLibrary
            ? `\nROW FORMAT SERDE '${serde.SerializationLibrary}'`
            : "";
  const props = Object.entries(t.Parameters ?? {}).filter(([k]) => !["transient_lastDdlTime", "EXTERNAL", "classification"].includes(k));
  const tbl = props.length ? `\nTBLPROPERTIES (${props.map(([k, v]) => `'${k}'='${v}'`).join(", ")})` : "";
  return `CREATE EXTERNAL TABLE ${quote(database)}.${quote(t.Name ?? "")} (\n${cols}\n)${parts}${row}\nLOCATION '${t.StorageDescriptor?.Location ?? ""}'${tbl}`;
}

export async function getTable(database: string, name: string): Promise<TTable> {
  const { glue: client } = await getClients();
  const t: Table = (await glue(() => client.send(new GetTableCommand({ DatabaseName: database, Name: name })))).Table ?? { Name: name };
  const summary = summaryOf(database, t);
  const partitions: TPartition[] = [];
  if (summary.partitionKeys.length) {
    let NextToken: string | undefined;
    do {
      const page = await glue(() => client.send(new GetPartitionsCommand({ DatabaseName: database, TableName: name, NextToken })));
      partitions.push(...(page.Partitions ?? []).map((p) => ({ values: p.Values ?? [], location: p.StorageDescriptor?.Location || null, created: iso(p.CreationTime) })));
      NextToken = page.NextToken;
    } while (NextToken);
    partitions.sort((a, b) => a.values.join("/").localeCompare(b.values.join("/")));
  }
  const where = summary.location ? splitS3(summary.location) : null;
  const all = where ? await objectsUnder(where.bucket, where.prefix, BUCKET_OBJECT_LIMIT) : [];
  const data = all.filter((o) => (o.Size ?? 0) > 0 && !/(^|\/)(_|\.)[^/]*$/.test(o.Key ?? "") && !(o.Key ?? "").endsWith("/"));
  const files: TTableFile[] = [...data]
    .sort((a, b) => (b.LastModified?.getTime() ?? 0) - (a.LastModified?.getTime() ?? 0))
    .slice(0, 100)
    .map((o) => ({ key: o.Key ?? "", size: o.Size ?? 0, modified: iso(o.LastModified) }));
  const totalBytes = data.reduce((n, o) => n + (o.Size ?? 0), 0);
  const bucketObjects = where ? (await objectsUnder(where.bucket, "", BUCKET_OBJECT_LIMIT)).length : null;
  const compressed = summary.format === "Parquet" || summary.format === "ORC" || (data.length > 0 && data.every((o) => COMPRESSED.test(o.Key ?? "")));

  // Partition folders under the location that the catalog doesn't have.
  const keys = summary.partitionKeys.map((k) => k.name);
  const loaded = new Set(partitions.map((p) => keys.map((k, i) => `${k}=${p.values[i]}`).join("/")));
  const folders = new Set<string>();
  if (keys.length && where) {
    for (const o of data) {
      const rest = (o.Key ?? "").slice(where.prefix.length).split("/").slice(0, keys.length);
      if (rest.length === keys.length && rest.every((seg, i) => seg.startsWith(`${keys[i]}=`))) folders.add(rest.join("/"));
    }
  }
  const unloaded = [...folders].filter((f) => !loaded.has(f)).sort();
  const strayFolders = !keys.length && data.some((o) => /\/[A-Za-z_][A-Za-z0-9_]*=[^/]+\//.test((o.Key ?? "").slice(where?.prefix.length ?? 0)));

  const checks: TCheck[] = [];
  const params = t.Parameters ?? {};
  if (summary.format === "View") {
    checks.push(check("View", "info", "A view stores a query, not data: querying it runs that query over its tables."));
  } else {
    if (!summary.location) checks.push(check("Location", "fail", "The table has no S3 location: queries return no rows."));
    else if (!data.length) checks.push(check("Location", "fail", `No files under ${summary.location}: queries return no rows. Upload files there, or fix the location.`));
    else checks.push(check("Location", "pass", `${data.length === 1 ? "1 file" : `${data.length} files`} under ${summary.location}, ${bytes(totalBytes)} in all.`));
    if (summary.format === "CSV" || summary.format === "JSON")
      checks.push(check("Format", "info", `${summary.format} is read whole: every query scans all ${bytes(totalBytes)}, whatever columns it uses. As Parquet (CREATE TABLE AS SELECT … WITH (format='PARQUET')), a query reads only its columns.`));
    else if (summary.format === "Parquet" || summary.format === "ORC") checks.push(check("Format", "pass", `${summary.format} is columnar: a query reads only the columns it uses.`));
    if (summary.format === "CSV" || summary.format === "JSON") {
      if (compressed) checks.push(check("Compression", "pass", "The files are compressed: Athena reads (and bills) the compressed bytes."));
      else if (data.length) checks.push(check("Compression", "info", "The files aren't compressed. Gzipped, a CSV is often about a third of the size, and a query scans that much less."));
    }
    if (summary.format === "CSV" && data.length) {
      const where2 = splitS3(summary.location ?? "");
      const line = where2 ? await firstLine(where2.bucket, files[files.length - 1]?.key ?? data[0].Key ?? "") : null;
      const cols = summary.columns.map((c) => c.name.toLowerCase());
      const looksLikeHeader = line !== null && line.split(params["field.delim"] ?? ",").some((v) => cols.includes(v.trim().replace(/^"|"$/g, "").toLowerCase()));
      const skips = Number(params["skip.header.line.count"] ?? "0") > 0;
      if (looksLikeHeader && !skips) checks.push(check("Header", "fail", `The first line of the files looks like a header (${line?.slice(0, 80)}), but the table doesn't skip it: it comes back as a row. Add TBLPROPERTIES ('skip.header.line.count'='1').`));
      else if (skips) checks.push(check("Header", "pass", "The table skips the files' first line (skip.header.line.count)."));
    }
    if (keys.length) {
      if (unloaded.length)
        checks.push(check("Partitions", "fail", `${unloaded.length === 1 ? "1 folder isn't" : `${unloaded.length} folders aren't`} loaded as partitions: ${unloaded.slice(0, 5).join(", ")}${unloaded.length > 5 ? ", …" : ""}. Choose Load partitions (MSCK REPAIR TABLE). On AWS a query skips folders that aren't loaded; the emulator reads them anyway.`));
      else checks.push(check("Partitions", "pass", `${partitions.length === 1 ? "1 partition" : `${partitions.length} partitions`} by ${keys.join(", ")}: a query that filters on ${keys[0]} reads only the matching folders.`));
    } else if (strayFolders) checks.push(check("Partitions", "info", "The files sit in key=value folders, but the table has no partition keys: every query reads every folder."));
    if (bucketObjects !== null) {
      const full = bucketObjects >= BUCKET_OBJECT_LIMIT * 0.9;
      checks.push(check("Bucket", full ? "fail" : "info", `The bucket holds ${bucketObjects >= BUCKET_OBJECT_LIMIT ? "1,000 or more" : bucketObjects.toLocaleString("en-US")} of the 1,000 objects the emulator allows${full ? ": query results and new files will soon be refused" : ""}.`));
    }
  }
  const failed = checks.find((c) => c.result === "fail");
  const verdict =
    summary.format === "View"
      ? `${name} is a view over other tables.`
      : failed
        ? failed.text
        : `Ready to query: ${summary.format}, ${data.length === 1 ? "1 file" : `${data.length} files`}, ${bytes(totalBytes)}${keys.length ? `, ${partitions.length === 1 ? "1 partition" : `${partitions.length} partitions`}` : ""}.`;
  return {
    ...summary,
    serde: t.StorageDescriptor?.SerdeInfo?.SerializationLibrary ?? null,
    inputFormat: t.StorageDescriptor?.InputFormat ?? null,
    parameters: Object.entries(params)
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    partitions,
    unloaded,
    files,
    fileCount: data.length,
    totalBytes,
    compressed,
    bucketObjects,
    ddl: ddlOf(database, t, summary.format),
    verdict,
    checks,
  };
}

export async function putDatabase(b: TDatabaseBody): Promise<{ name: string }> {
  const { glue: client } = await getClients();
  await glue(() => client.send(new CreateDatabaseCommand({ DatabaseInput: { Name: b.name, Description: b.description || undefined } })));
  return { name: b.name };
}

export async function deleteDatabase(name: string): Promise<void> {
  const { glue: client } = await getClients();
  await glue(() => client.send(new DeleteDatabaseCommand({ Name: name })));
}

export async function deleteTable(database: string, name: string): Promise<void> {
  const { glue: client } = await getClients();
  await glue(() => client.send(new DeleteTableCommand({ DatabaseName: database, Name: name })));
}
