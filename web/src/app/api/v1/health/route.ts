import { checkEmulatorHealth } from "@/server/emulator/health";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json(await checkEmulatorHealth()));
