import { route } from "@/server/http/handler";
import { listSubnetGroups } from "@/server/rds/others";

export const GET = route(async () => Response.json({ subnetGroups: await listSubnetGroups() }));
