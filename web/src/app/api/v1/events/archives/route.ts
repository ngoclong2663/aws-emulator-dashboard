import { listArchives } from "@/server/events/archives";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ archives: await listArchives() }));
