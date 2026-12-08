import { credentialsSchema } from "@/features/cognito/schemas/cognito-schemas";
import { getCredentials } from "@/server/cognito/identity";
import { readJson, route } from "@/server/http/handler";

/** Refusals are answers (200 with the checks). The secret key never leaves the server. */
export const POST = route(async (request) => Response.json(await getCredentials(credentialsSchema.parse(await readJson(request)))));
