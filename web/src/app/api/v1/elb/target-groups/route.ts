import { targetGroupsQuerySchema } from "@/features/elb/schemas/elb-schemas";
import { listTargetGroups } from "@/server/elb/target-groups";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) =>
  Response.json({ targetGroups: await listTargetGroups(targetGroupsQuerySchema.parse(queryOf(request))) }),
);
