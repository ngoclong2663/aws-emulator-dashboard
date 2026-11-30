import { changeTypeSchema, instanceParamSchema } from "@/features/ec2/schemas/ec2-schemas";
import { changeType } from "@/server/ec2/instances";
import { readJson, route } from "@/server/http/handler";

/** Stopped instances only: INCORRECT_INSTANCE_STATE otherwise. */
export const PATCH = route<{ id: string }>(async (request, params) => {
  const { id } = instanceParamSchema.parse(params);
  await changeType(id, changeTypeSchema.parse(await readJson(request)).instanceType);
  return new Response(null, { status: 204 });
});
