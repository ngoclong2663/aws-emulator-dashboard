import { loadBalancerArnSchema, protectionSchema } from "@/features/elb/schemas/elb-schemas";
import { setProtection } from "@/server/elb/load-balancer-writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => {
  const { arn } = loadBalancerArnSchema.parse(queryOf(request));
  await setProtection(arn, protectionSchema.parse(await readJson(request)).enabled);
  return new Response(null, { status: 204 });
});
