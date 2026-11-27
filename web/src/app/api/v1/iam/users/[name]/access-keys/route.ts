import { nameParamSchema } from "@/server/iam/params";
import { createAccessKey } from "@/server/iam/users";
import { route } from "@/server/http/handler";

/** Returns the secret once. It is never stored or logged by the console. */
export const POST = route<{ name: string }>(async (_request, params) =>
  Response.json(await createAccessKey(nameParamSchema.parse(params).name), {
    status: 201,
    headers: { "Cache-Control": "no-store" },
  }),
);
