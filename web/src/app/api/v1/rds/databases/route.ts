import { createDatabaseSchema, databasesQuerySchema } from "@/features/rds/schemas/rds-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listClusters } from "@/server/rds/clusters";
import { createDatabase } from "@/server/rds/instance-writes";
import { listInstances } from "@/server/rds/instances";

export const GET = route(async (request) => {
  const { vpc } = databasesQuerySchema.parse(queryOf(request));
  const [instances, clusters] = await Promise.all([listInstances(vpc), listClusters(vpc)]);
  return Response.json({ instances, clusters });
});

export const POST = route(async (request) => Response.json(await createDatabase(createDatabaseSchema.parse(await readJson(request))), { status: 201 }));
