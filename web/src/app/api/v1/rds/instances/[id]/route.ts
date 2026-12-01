import { databaseParamSchema } from "@/features/rds/schemas/rds-schemas";
import { route } from "@/server/http/handler";
import { getInstance } from "@/server/rds/instances";

export const GET = route<{ id: string }>(async (_request, params) => Response.json(await getInstance(databaseParamSchema.parse(params).id)));
