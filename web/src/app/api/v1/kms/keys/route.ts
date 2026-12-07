import { route } from "@/server/http/handler";
import { listKeys } from "@/server/kms/keys";

export const GET = route(async () => Response.json(await listKeys()));
