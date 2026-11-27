import { createRoleSchema } from "@/features/iam/schemas/iam-schemas";
import { createRole, listRoles } from "@/server/iam/roles";
import { readJson, route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ roles: await listRoles() }));

export const POST = route(async (request) => {
  const { name, trustPolicy, description } = createRoleSchema.parse(await readJson(request));
  await createRole(name, trustPolicy, description);
  return Response.json({ name }, { status: 201 });
});
