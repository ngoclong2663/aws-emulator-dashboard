import { backupJobSchema, jobsQuerySchema } from "@/features/backup/schemas/backup-schemas";
import { listJobs, startBackup } from "@/server/backup/jobs";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json({ jobs: await listJobs(jobsQuerySchema.parse(queryOf(request)).kind) }));

export const POST = route(async (request) => Response.json(await startBackup(backupJobSchema.parse(await readJson(request)))));
