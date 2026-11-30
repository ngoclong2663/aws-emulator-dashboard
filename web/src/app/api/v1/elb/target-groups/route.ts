import { createTargetGroupSchema, targetGroupsQuerySchema } from "@/features/elb/schemas/elb-schemas";
import { createTargetGroup } from "@/server/elb/target-group-writes";
import { listTargetGroups } from "@/server/elb/target-groups";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) =>
  Response.json({ targetGroups: await listTargetGroups(targetGroupsQuerySchema.parse(queryOf(request))) }),
);

export const POST = route(async (request) => Response.json(await createTargetGroup(createTargetGroupSchema.parse(await readJson(request))), { status: 201 }));
