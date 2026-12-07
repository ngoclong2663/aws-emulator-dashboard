import { readSchema } from "@/features/kinesis/schemas/kinesis-schemas";
import { readJson, route } from "@/server/http/handler";
import { readRecords } from "@/server/kinesis/streams";

export const POST = route(async (request) => Response.json(await readRecords(readSchema.parse(await readJson(request)))));
