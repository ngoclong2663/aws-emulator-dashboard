import { createUserSchema } from "@/features/iam/schemas/iam-schemas";
import { createUser, listUsers } from "@/server/iam/users";
import { readJson, route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ users: await listUsers() }));

export const POST = route(async (request) => {
  const { name, path } = createUserSchema.parse(await readJson(request));
  await createUser(name, path);
  return Response.json({ name }, { status: 201 });
});
