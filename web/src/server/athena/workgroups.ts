import "server-only";

import {
  CreateWorkGroupCommand,
  DeleteWorkGroupCommand,
  GetWorkGroupCommand,
  ListWorkGroupsCommand,
  UpdateWorkGroupCommand,
  type WorkGroup,
} from "@aws-sdk/client-athena";
import { DeleteObjectsCommand, ListObjectsV2Command, type _Object } from "@aws-sdk/client-s3";
import { GetTableCommand } from "@aws-sdk/client-glue";

import type { TPartitionsBody, TWorkgroupBody } from "@/features/athena/schemas/athena-schemas";
import type { TWorkgroup } from "@/features/athena/types";
import { splitS3 } from "@/features/glue/lib/glue";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { startQuery } from "./queries";

import { athena, iso } from "./shared";

/** The files Athena writes for one query: <query id>.csv, .csv.metadata or .txt. */
const RESULT_FILE = /(^|\/)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(csv|csv\.metadata|txt)$/;

async function objectsOf(bucket: string): Promise<_Object[] | null> {
  const { s3 } = await getClients();
  const out: _Object[] = [];
  let ContinuationToken: string | undefined;
  try {
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken }));
      out.push(...(page.Contents ?? []));
      ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (ContinuationToken && out.length < 5000);
    return out;
  } catch {
    return null;
  }
}

async function workgroupOf(w: WorkGroup): Promise<TWorkgroup> {
  const c = w.Configuration ?? {};
  const outputLocation = c.ResultConfiguration?.OutputLocation || null;
  let resultFiles: number | null = null;
  let bucketObjects: number | null = null;
  if (outputLocation) {
    const where = splitS3(outputLocation);
    const objects = where ? await objectsOf(where.bucket) : null;
    if (where && objects) {
      const { prefix } = where;
      bucketObjects = objects.length;
      resultFiles = objects.filter((o) => (o.Key ?? "").startsWith(prefix) && RESULT_FILE.test(o.Key ?? "")).length;
    }
  }
  return {
    name: w.Name ?? "",
    state: w.State ?? "ENABLED",
    description: w.Description || null,
    outputLocation,
    enforce: c.EnforceWorkGroupConfiguration ?? false,
    cutoff: c.BytesScannedCutoffPerQuery ?? null,
    engine: c.EngineVersion?.EffectiveEngineVersion ?? c.EngineVersion?.SelectedEngineVersion ?? null,
    created: iso(w.CreationTime),
    resultFiles,
    bucketObjects,
  };
}

export async function listWorkgroups(): Promise<TWorkgroup[]> {
  const { athena: client } = await getClients();
  const names: string[] = [];
  let NextToken: string | undefined;
  do {
    const page = await athena(() => client.send(new ListWorkGroupsCommand({ NextToken })));
    names.push(...(page.WorkGroups ?? []).map((w) => w.Name ?? ""));
    NextToken = page.NextToken;
  } while (NextToken);
  const out: TWorkgroup[] = [];
  for (const name of names.sort((a, b) => (a === "primary" ? -1 : b === "primary" ? 1 : a.localeCompare(b)))) {
    const w = (await athena(() => client.send(new GetWorkGroupCommand({ WorkGroup: name })))).WorkGroup;
    if (w) out.push(await workgroupOf(w));
  }
  return out;
}

export async function getWorkgroup(name: string): Promise<WorkGroup> {
  const { athena: client } = await getClients();
  return (await athena(() => client.send(new GetWorkGroupCommand({ WorkGroup: name })))).WorkGroup ?? { Name: name };
}

export async function putWorkgroup(b: TWorkgroupBody): Promise<{ name: string }> {
  const { athena: client } = await getClients();
  const cutoff = b.cutoffMb ? b.cutoffMb * 1024 * 1024 : undefined;
  if (b.update) {
    await athena(() =>
      client.send(
        new UpdateWorkGroupCommand({
          WorkGroup: b.name,
          Description: b.description,
          ConfigurationUpdates: {
            EnforceWorkGroupConfiguration: b.enforce,
            ResultConfigurationUpdates: b.outputLocation ? { OutputLocation: b.outputLocation } : { RemoveOutputLocation: true },
            ...(cutoff ? { BytesScannedCutoffPerQuery: cutoff } : { RemoveBytesScannedCutoffPerQuery: true }),
          },
        }),
      ),
    );
  } else {
    await athena(() =>
      client.send(
        new CreateWorkGroupCommand({
          Name: b.name,
          Description: b.description || undefined,
          Configuration: {
            EnforceWorkGroupConfiguration: b.enforce,
            ResultConfiguration: b.outputLocation ? { OutputLocation: b.outputLocation } : undefined,
            BytesScannedCutoffPerQuery: cutoff,
          },
        }),
      ),
    );
  }
  return { name: b.name };
}

export async function deleteWorkgroup(name: string): Promise<void> {
  if (name === "primary") throw new ApiError(400, "PRIMARY_WORKGROUP", "The primary workgroup can't be deleted.", {});
  const { athena: client } = await getClients();
  await athena(() => client.send(new DeleteWorkGroupCommand({ WorkGroup: name, RecursiveDeleteOption: true })));
}

/** Deletes the query result files under a workgroup's output location; other objects stay. */
export async function cleanupResults(workgroup: string): Promise<{ deleted: number }> {
  const w = await getWorkgroup(workgroup);
  const location = w.Configuration?.ResultConfiguration?.OutputLocation;
  if (!location) throw new ApiError(400, "NO_OUTPUT_LOCATION", `Workgroup ${workgroup} has no output location, so it has no result files to delete.`, {});
  const where = splitS3(location);
  if (!where) return { deleted: 0 };
  const { bucket, prefix } = where;
  const objects = (await objectsOf(bucket)) ?? [];
  const keys = objects.map((o) => o.Key ?? "").filter((k) => k.startsWith(prefix) && RESULT_FILE.test(k));
  const { s3 } = await getClients();
  for (let i = 0; i < keys.length; i += 1000) {
    await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
  }
  return { deleted: keys.length };
}

/** Runs MSCK REPAIR TABLE, which adds the partition folders under the table's location to the catalog. */
export async function loadPartitions(b: TPartitionsBody): Promise<{ id: string; state: string }> {
  const { glue } = await getClients();
  const w = await getWorkgroup(b.workgroup);
  let outputLocation = "";
  if (!w.Configuration?.ResultConfiguration?.OutputLocation) {
    const t = (await glue.send(new GetTableCommand({ DatabaseName: b.database, Name: b.table })).catch(() => null))?.Table;
    const location = t?.StorageDescriptor?.Location;
    const where = location ? splitS3(location) : null;
    if (!where) throw new ApiError(404, "TABLE_NOT_FOUND", `Table ${b.table} not found in database ${b.database}.`, {});
    outputLocation = `s3://${where.bucket}/athena-results/`;
  }
  return startQuery({ sql: `MSCK REPAIR TABLE \`${b.table}\``, database: b.database, workgroup: b.workgroup, outputLocation });
}
