import { listUsers } from "@/server/elasticache/others";
import { route } from "@/server/http/handler";

/** With their groups. Passwords are never returned by AWS. */
export const GET = route(async () => Response.json(await listUsers()));
