import { exportQuerySchema } from "@/features/ssm/schemas/ssm-schemas";
import { route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";
import { exportParameters } from "@/server/ssm/export";

/** Decrypted values: never stored. */
export const GET = route(async (request) => {
  const { path, format } = exportQuerySchema.parse(queryOf(request));
  return Response.json(await exportParameters(path, format), NO_STORE);
});
