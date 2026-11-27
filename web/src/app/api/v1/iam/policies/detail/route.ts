import { arnFromQuery } from "@/server/iam/params";
import { deletePolicy, getPolicy } from "@/server/iam/policies";
import { route } from "@/server/http/handler";

/** Policy ARNs contain slashes and colons, so they travel as `?arn=`. */
export const GET = route(async (request) => Response.json(await getPolicy(arnFromQuery(request))));

export const DELETE = route(async (request) => {
  await deletePolicy(arnFromQuery(request));
  return new Response(null, { status: 204 });
});
