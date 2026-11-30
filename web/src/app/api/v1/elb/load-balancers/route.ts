import { loadBalancersQuerySchema } from "@/features/elb/schemas/elb-schemas";
import { listLoadBalancers } from "@/server/elb/load-balancers";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) =>
  Response.json({ loadBalancers: await listLoadBalancers(loadBalancersQuerySchema.parse(queryOf(request)).vpc) }),
);
