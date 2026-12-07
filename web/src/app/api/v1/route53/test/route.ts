import { testSchema } from "@/features/route53/schemas/route53-schemas";
import { readJson, route } from "@/server/http/handler";
import { NO_STORE } from "@/server/http/query";
import { testRecord } from "@/server/route53/zones";

export const POST = route(async (request) => Response.json(await testRecord(testSchema.parse(await readJson(request))), NO_STORE));
