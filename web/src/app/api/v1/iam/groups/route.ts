import { createGroupSchema } from "@/features/iam/schemas/iam-schemas";
import { readJson, route } from "@/server/http/handler";
import { createGroup, listGroups } from "@/server/iam/groups";

export const GET = route(async () => Response.json({ groups: await listGroups() }));

export const POST = route(async (request) => {
  const { name, path } = createGroupSchema.parse(await readJson(request));
  await createGroup(name, path);
  return Response.json({ name }, { status: 201 });
});
