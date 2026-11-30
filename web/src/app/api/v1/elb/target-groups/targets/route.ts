import { targetGroupArnSchema, targetsSchema } from "@/features/elb/schemas/elb-schemas";
import { deregisterTargets, registerTargets } from "@/server/elb/target-group-writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const POST = route(async (request) => {
  const { arn } = targetGroupArnSchema.parse(queryOf(request));
  await registerTargets(arn, targetsSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const { arn } = targetGroupArnSchema.parse(queryOf(request));
  await deregisterTargets(arn, targetsSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
