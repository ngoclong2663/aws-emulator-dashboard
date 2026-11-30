import { healthCheckSchema, targetGroupArnSchema } from "@/features/elb/schemas/elb-schemas";
import { deleteTargetGroup, updateHealthCheck } from "@/server/elb/target-group-writes";
import { getTargetGroup } from "@/server/elb/target-groups";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getTargetGroup(targetGroupArnSchema.parse(queryOf(request)).arn)));

/** Its health check: the rest of a target group can't change. */
export const PUT = route(async (request) => {
  const { arn } = targetGroupArnSchema.parse(queryOf(request));
  await updateHealthCheck(arn, healthCheckSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteTargetGroup(targetGroupArnSchema.parse(queryOf(request)).arn);
  return new Response(null, { status: 204 });
});
