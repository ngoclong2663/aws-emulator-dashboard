import { defaultVersionSchema, policyVersionSchema, versionQuerySchema } from "@/features/iam/schemas/iam-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { arnFromQuery } from "@/server/iam/params";
import { createVersion, deleteVersion, listVersions, setDefaultVersion } from "@/server/iam/versions";

/** Policy ARNs contain "/" and ":", so they travel as ?arn=. */
export const GET = route(async (request) => Response.json({ versions: await listVersions(arnFromQuery(request)) }));

export const POST = route(async (request) => {
  const arn = arnFromQuery(request);
  const { document } = policyVersionSchema.parse(await readJson(request));
  return Response.json(await createVersion(arn, document), { status: 201 });
});

/** Sets the default version. */
export const PUT = route(async (request) => {
  const arn = arnFromQuery(request);
  await setDefaultVersion(arn, defaultVersionSchema.parse(await readJson(request)).versionId);
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const arn = arnFromQuery(request);
  await deleteVersion(arn, versionQuerySchema.parse(queryOf(request)).versionId);
  return new Response(null, { status: 204 });
});
