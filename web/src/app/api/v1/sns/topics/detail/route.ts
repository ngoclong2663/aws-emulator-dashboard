import { topicQuerySchema } from "@/features/sns/schemas/sns-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getTopic } from "@/server/sns/topics";

export const GET = route(async (request) => Response.json(await getTopic(topicQuerySchema.parse(queryOf(request)).arn)));
