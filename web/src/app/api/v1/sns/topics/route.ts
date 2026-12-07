import { route } from "@/server/http/handler";
import { listTopics } from "@/server/sns/topics";

export const GET = route(async () => Response.json(await listTopics()));
