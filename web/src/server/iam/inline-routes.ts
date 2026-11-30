import "server-only";

import { inlinePolicySchema, policyQuerySchema } from "@/features/iam/schemas/iam-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

import { deleteInline, putInline, type TIdentityKind } from "./inline";
import { nameParamSchema } from "./params";

/** Users, roles and groups take inline policies the same way. */
export const inlineRoutes = (kind: TIdentityKind) => ({
  PUT: route<{ name: string }>(async (request, params) => {
    const { name } = nameParamSchema.parse(params);
    await putInline(kind, name, inlinePolicySchema.parse(await readJson(request)));
    return new Response(null, { status: 204 });
  }),
  DELETE: route<{ name: string }>(async (request, params) => {
    const { name } = nameParamSchema.parse(params);
    await deleteInline(kind, name, policyQuerySchema.parse(queryOf(request)).policy);
    return new Response(null, { status: 204 });
  }),
});
