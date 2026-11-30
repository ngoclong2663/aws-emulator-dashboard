import { randomPasswordQuerySchema } from "@/features/secrets/schemas/secrets-schemas";
import { route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";
import { randomPassword } from "@/server/secrets/secrets";

export const GET = route(async (request) => {
  const { length, excludePunctuation } = randomPasswordQuerySchema.parse(queryOf(request));
  return Response.json(await randomPassword(length, excludePunctuation === "true"), NO_STORE);
});
