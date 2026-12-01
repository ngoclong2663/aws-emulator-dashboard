import { databasesQuerySchema } from "@/features/rds/schemas/rds-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listClusters } from "@/server/rds/clusters";
import { listInstances } from "@/server/rds/instances";

export const GET = route(async (request) => {
  const { vpc } = databasesQuerySchema.parse(queryOf(request));
  const [instances, clusters] = await Promise.all([listInstances(vpc), listClusters(vpc)]);
  return Response.json({ instances, clusters });
});
