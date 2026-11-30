import { actionSchema } from "@/features/ec2/schemas/ec2-schemas";
import { runAction } from "@/server/ec2/instances";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => {
  const { action, ids } = actionSchema.parse(await readJson(request));
  return Response.json({ changes: await runAction(action, ids) });
});
