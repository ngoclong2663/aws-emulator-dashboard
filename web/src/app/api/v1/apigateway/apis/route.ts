import { listApis } from "@/server/apigateway/apis";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json(await listApis()));
