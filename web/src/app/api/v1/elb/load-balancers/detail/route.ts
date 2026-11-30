import { loadBalancerArnSchema } from "@/features/elb/schemas/elb-schemas";
import { deleteLoadBalancer } from "@/server/elb/load-balancer-writes";
import { getLoadBalancer } from "@/server/elb/load-balancers";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getLoadBalancer(loadBalancerArnSchema.parse(queryOf(request)).arn)));

export const DELETE = route(async (request) => {
  await deleteLoadBalancer(loadBalancerArnSchema.parse(queryOf(request)).arn);
  return new Response(null, { status: 204 });
});
