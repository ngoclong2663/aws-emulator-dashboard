import { databaseParamSchema } from "@/features/rds/schemas/rds-schemas";
import { route } from "@/server/http/handler";
import { getCluster } from "@/server/rds/clusters";

export const GET = route<{ id: string }>(async (_request, params) => Response.json(await getCluster(databaseParamSchema.parse(params).id)));
