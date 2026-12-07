import { streamQuerySchema } from "@/features/kinesis/schemas/kinesis-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getStream } from "@/server/kinesis/streams";

export const GET = route(async (request) => Response.json(await getStream(streamQuerySchema.parse(queryOf(request)).name)));
