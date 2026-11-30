import { createLoadBalancerSchema, loadBalancersQuerySchema } from "@/features/elb/schemas/elb-schemas";
import { createLoadBalancer } from "@/server/elb/load-balancer-writes";
import { listLoadBalancers } from "@/server/elb/load-balancers";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) =>
  Response.json({ loadBalancers: await listLoadBalancers(loadBalancersQuerySchema.parse(queryOf(request)).vpc) }),
);

export const POST = route(async (request) => Response.json(await createLoadBalancer(createLoadBalancerSchema.parse(await readJson(request))), { status: 201 }));
