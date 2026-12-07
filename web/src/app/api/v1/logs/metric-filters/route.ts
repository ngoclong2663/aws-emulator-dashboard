import { metricFilterDeleteSchema, metricFilterSchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { deleteMetricFilter, putMetricFilter } from "@/server/logs/groups";

export const PUT = route(async (request) => Response.json(await putMetricFilter(metricFilterSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = metricFilterDeleteSchema.parse(queryOf(request));
  await deleteMetricFilter(q.group, q.name);
  return new Response(null, { status: 204 });
});
