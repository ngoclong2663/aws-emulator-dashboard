import { jobQuerySchema } from "@/features/backup/schemas/backup-schemas";
import { getJob } from "@/server/backup/jobs";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const q = jobQuerySchema.parse(queryOf(request));
  return Response.json(await getJob(q.kind, q.id));
});
