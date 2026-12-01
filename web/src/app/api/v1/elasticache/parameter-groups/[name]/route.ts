import { cacheParameterGroupParamSchema } from "@/features/elasticache/schemas/elasticache-schemas";
import { listParameters } from "@/server/elasticache/others";
import { route } from "@/server/http/handler";

export const GET = route<{ name: string }>(async (_request, params) =>
  Response.json({ parameters: await listParameters(cacheParameterGroupParamSchema.parse(params).name) }),
);
