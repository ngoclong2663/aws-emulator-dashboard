import { loadBalancerArnSchema } from "@/features/elb/schemas/elb-schemas";
import { getLoadBalancer } from "@/server/elb/load-balancers";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getLoadBalancer(loadBalancerArnSchema.parse(queryOf(request)).arn)));
