import { signInSchema } from "@/features/cognito/schemas/cognito-schemas";
import { signIn } from "@/server/cognito/signin";
import { readJson, route } from "@/server/http/handler";

/** Refusals are answers (200 with the checks), not errors. Passwords and tokens are only forwarded. */
export const POST = route(async (request) => Response.json(await signIn(signInSchema.parse(await readJson(request)))));
