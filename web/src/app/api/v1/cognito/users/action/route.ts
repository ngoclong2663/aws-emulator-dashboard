import { userActionSchema } from "@/features/cognito/schemas/cognito-schemas";
import { userAction } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => {
  await userAction(userActionSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
