import { listInstanceTypes } from "@/server/ec2/catalog";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ types: await listInstanceTypes() }));
