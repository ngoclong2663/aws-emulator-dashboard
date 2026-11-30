import { targetGroupArnSchema } from "@/features/elb/schemas/elb-schemas";
import { getTargetGroup } from "@/server/elb/target-groups";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getTargetGroup(targetGroupArnSchema.parse(queryOf(request)).arn)));
