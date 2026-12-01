import { parameterGroupParamSchema } from "@/features/rds/schemas/rds-schemas";
import { route } from "@/server/http/handler";
import { listParameters } from "@/server/rds/others";

export const GET = route<{ name: string }>(async (_request, params) =>
  Response.json({ parameters: await listParameters(parameterGroupParamSchema.parse(params).name) }),
);
