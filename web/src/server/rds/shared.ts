import "server-only";

import { paginateDescribeEvents, type DBSubnetGroup, type SourceType, type Tag } from "@aws-sdk/client-rds";

import type { TEvent, TPair } from "@/features/rds/types";
import { getClients } from "@/server/emulator/clients";
import { collect } from "@/server/vpc/shared";

export const toPairs = (tags: Tag[] | undefined): TPair[] => (tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })).sort((a, b) => (a.key < b.key ? -1 : 1));
export const byId = <TItem extends { id: string }>(items: TItem[]) => items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
export const subnetIdsOf = (group: DBSubnetGroup | undefined) => (group?.Subnets ?? []).map((s) => s.SubnetIdentifier ?? "").sort();
export const groupIdsOf = (list: { VpcSecurityGroupId?: string }[] | undefined) => (list ?? []).map((g) => g.VpcSecurityGroupId ?? "").sort();

/** The last day's events, newest first. */
export async function eventsOf(id: string, type: SourceType): Promise<TEvent[]> {
  const { rds } = await getClients();
  const found = await collect(paginateDescribeEvents({ client: rds }, { SourceIdentifier: id, SourceType: type, Duration: 1440 }), (p) => p.Events);
  return found
    .map((e) => ({ at: e.Date?.toISOString() ?? null, message: e.Message ?? "" }))
    .reverse()
    .sort((a, b) => ((a.at ?? "") === (b.at ?? "") ? 0 : (a.at ?? "") < (b.at ?? "") ? 1 : -1));
}
