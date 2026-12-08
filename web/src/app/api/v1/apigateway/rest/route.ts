import { apiQuerySchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deleteRestApi } from "@/server/apigateway/writes";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const DELETE = route(async (request) => {
  await deleteRestApi(apiQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
