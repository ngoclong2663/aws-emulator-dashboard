import { createSnapshotSchema, snapshotQuerySchema } from "@/features/rds/schemas/rds-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listSnapshots } from "@/server/rds/others";
import { createSnapshot, deleteSnapshot } from "@/server/rds/snapshot-writes";

export const GET = route(async () => Response.json({ snapshots: await listSnapshots() }));

export const POST = route(async (request) => Response.json(await createSnapshot(createSnapshotSchema.parse(await readJson(request))), { status: 201 }));

/** Identifiers may have a colon, so they travel as ?id=. */
export const DELETE = route(async (request) => {
  await deleteSnapshot(snapshotQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
