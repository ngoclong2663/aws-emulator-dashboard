import { createKeyPairSchema, keyPairQuerySchema } from "@/features/ec2/schemas/ec2-schemas";
import { createKeyPair, deleteKeyPair, listKeyPairs } from "@/server/ec2/catalog";
import { readJson, route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json({ keyPairs: await listKeyPairs() }));

/** The answer holds the private key: never stored. */
export const POST = route(async (request) =>
  Response.json(await createKeyPair(createKeyPairSchema.parse(await readJson(request))), { status: 201, ...NO_STORE }),
);

/** Names can hold slashes, so they travel as ?name=. */
export const DELETE = route(async (request) => {
  await deleteKeyPair(keyPairQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
