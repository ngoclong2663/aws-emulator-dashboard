import { restoreSnapshotSchema } from "@/features/rds/schemas/rds-schemas";
import { readJson, route } from "@/server/http/handler";
import { restoreSnapshot } from "@/server/rds/snapshot-writes";

export const POST = route(async (request) => Response.json(await restoreSnapshot(restoreSnapshotSchema.parse(await readJson(request))), { status: 201 }));
