import "server-only";

import { paginateDescribeDBEngineVersions, paginateDescribeOrderableDBInstanceOptions } from "@aws-sdk/client-rds";

import type { TOptions } from "@/features/rds/types";
import { getClients } from "@/server/emulator/clients";
import { collect } from "@/server/vpc/shared";

/** Without a version: the engine's default one. */
export async function listOptions(engine: string, wanted: string | undefined): Promise<TOptions> {
  const { rds } = await getClients();
  const [all, defaults] = await Promise.all([
    collect(paginateDescribeDBEngineVersions({ client: rds }, { Engine: engine }), (p) => p.DBEngineVersions),
    collect(paginateDescribeDBEngineVersions({ client: rds }, { Engine: engine, DefaultOnly: true }), (p) => p.DBEngineVersions),
  ]);
  const defaultVersion = defaults[0]?.EngineVersion ?? "";
  const version = wanted ?? defaultVersion;
  const orderable = version
    ? await collect(paginateDescribeOrderableDBInstanceOptions({ client: rds }, { Engine: engine, EngineVersion: version }), (p) => p.OrderableDBInstanceOptions)
    : [];
  return {
    // They come oldest first.
    versions: all.map((v) => v.EngineVersion ?? "").reverse(),
    defaultVersion,
    version,
    classes: [...new Set(orderable.map((o) => o.DBInstanceClass ?? ""))].sort(),
  };
}
