import { streamUpdateSchema } from "@/features/kinesis/schemas/kinesis-schemas";
import { readJson, route } from "@/server/http/handler";
import { listStreams, updateStream } from "@/server/kinesis/streams";

export const GET = route(async () => Response.json(await listStreams()));

export const PUT = route(async (request) => Response.json(await updateStream(streamUpdateSchema.parse(await readJson(request)))));
