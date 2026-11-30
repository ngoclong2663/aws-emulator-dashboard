import { simulateSchema } from "@/features/iam/schemas/iam-schemas";
import { readJson, route } from "@/server/http/handler";
import { simulate } from "@/server/iam/simulate";

export const POST = route(async (request) => Response.json({ results: await simulate(simulateSchema.parse(await readJson(request))) }));
