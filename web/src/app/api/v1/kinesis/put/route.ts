import { putSchema } from "@/features/kinesis/schemas/kinesis-schemas";
import { readJson, route } from "@/server/http/handler";
import { putRecord } from "@/server/kinesis/streams";

export const POST = route(async (request) => Response.json(await putRecord(putSchema.parse(await readJson(request)))));
