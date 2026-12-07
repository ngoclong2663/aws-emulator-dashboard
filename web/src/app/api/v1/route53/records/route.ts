import { changeSchema } from "@/features/route53/schemas/route53-schemas";
import { readJson, route } from "@/server/http/handler";
import { changeRecords } from "@/server/route53/zones";

export const PUT = route(async (request) => Response.json(await changeRecords(changeSchema.parse(await readJson(request)))));
