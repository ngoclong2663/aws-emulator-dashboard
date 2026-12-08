import { recoveryPointQuerySchema } from "@/features/backup/schemas/backup-schemas";
import { deleteRecoveryPoint } from "@/server/backup/vaults";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const DELETE = route(async (request) => {
  const q = recoveryPointQuerySchema.parse(queryOf(request));
  await deleteRecoveryPoint(q.vault, q.arn);
  return new Response(null, { status: 204 });
});
