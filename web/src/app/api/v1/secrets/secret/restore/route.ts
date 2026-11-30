import { secretQuerySchema } from "@/features/secrets/schemas/secrets-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { restoreSecret } from "@/server/secrets/secrets";

export const POST = route(async (request) => {
  await restoreSecret(secretQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
