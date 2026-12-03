import { route } from "@/server/http/handler";
import { listTags } from "@/server/tags/resources";

export const GET = route(async () => Response.json({ tags: await listTags() }));
