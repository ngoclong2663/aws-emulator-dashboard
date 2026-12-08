import { getCatalog } from "@/server/glue/catalog";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json(await getCatalog()));
