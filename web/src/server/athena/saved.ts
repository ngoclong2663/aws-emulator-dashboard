import "server-only";

import { BatchGetNamedQueryCommand, CreateNamedQueryCommand, DeleteNamedQueryCommand, ListNamedQueriesCommand, ListWorkGroupsCommand } from "@aws-sdk/client-athena";

import type { TSavedBody } from "@/features/athena/schemas/athena-schemas";
import type { TSavedQuery } from "@/features/athena/types";
import { getClients } from "@/server/emulator/clients";

import { athena } from "./shared";

/** Saved (named) queries of every workgroup. */
export async function listSaved(): Promise<TSavedQuery[]> {
  const { athena: client } = await getClients();
  const groups = ((await athena(() => client.send(new ListWorkGroupsCommand({})))).WorkGroups ?? []).map((w) => w.Name ?? "");
  const out: TSavedQuery[] = [];
  for (const workgroup of groups) {
    const ids: string[] = [];
    let NextToken: string | undefined;
    do {
      const page = await athena(() => client.send(new ListNamedQueriesCommand({ WorkGroup: workgroup, NextToken })));
      ids.push(...(page.NamedQueryIds ?? []));
      NextToken = page.NextToken;
    } while (NextToken);
    for (let i = 0; i < ids.length; i += 50) {
      const found = (await athena(() => client.send(new BatchGetNamedQueryCommand({ NamedQueryIds: ids.slice(i, i + 50) })))).NamedQueries ?? [];
      out.push(
        ...found.map((q) => ({
          id: q.NamedQueryId ?? "",
          name: q.Name ?? "",
          description: q.Description || null,
          database: q.Database ?? "",
          sql: q.QueryString ?? "",
          workgroup: q.WorkGroup ?? workgroup,
        })),
      );
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function putSaved(b: TSavedBody): Promise<{ id: string }> {
  const { athena: client } = await getClients();
  const r = await athena(() =>
    client.send(new CreateNamedQueryCommand({ Name: b.name, Description: b.description || undefined, Database: b.database, QueryString: b.sql, WorkGroup: b.workgroup })),
  );
  return { id: r.NamedQueryId ?? "" };
}

export async function deleteSaved(id: string): Promise<void> {
  const { athena: client } = await getClients();
  await athena(() => client.send(new DeleteNamedQueryCommand({ NamedQueryId: id })));
}
