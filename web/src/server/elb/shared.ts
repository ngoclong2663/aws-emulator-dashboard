import "server-only";

import { DescribeTagsCommand } from "@aws-sdk/client-elastic-load-balancing-v2";

import type { TPair } from "@/features/elb/types";
import { getClients } from "@/server/emulator/clients";

export const toPairs = (list: { Key?: string; Value?: string }[] | undefined): TPair[] =>
  (list ?? []).map((p) => ({ key: p.Key ?? "", value: p.Value ?? "" })).sort((a, b) => (a.key < b.key ? -1 : 1));

export const byName = <TItem extends { name: string; arn: string }>(items: TItem[]) =>
  items.sort((a, b) => (a.name + a.arn < b.name + b.arn ? -1 : 1));

export async function tagsOf(arn: string): Promise<TPair[]> {
  const { elb } = await getClients();
  return toPairs((await elb.send(new DescribeTagsCommand({ ResourceArns: [arn] }))).TagDescriptions?.[0]?.Tags);
}
