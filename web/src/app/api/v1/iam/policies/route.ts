import { z } from "zod";

import { createPolicySchema } from "@/features/iam/schemas/iam-schemas";
import { createPolicy, listPolicies } from "@/server/iam/policies";
import { readJson, route } from "@/server/http/handler";

const scopeSchema = z.enum(["local", "aws"]).default("local");

export const GET = route(async (request) => {
  const scope = scopeSchema.parse(new URL(request.url).searchParams.get("scope") ?? undefined);
  return Response.json({ policies: await listPolicies(scope) });
});

export const POST = route(async (request) => {
  const { name, document, description } = createPolicySchema.parse(await readJson(request));
  return Response.json(await createPolicy(name, document, description), { status: 201 });
});
