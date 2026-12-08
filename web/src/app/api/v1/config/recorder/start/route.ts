import { setRecording } from "@/server/config/writes";
import { route } from "@/server/http/handler";

export const POST = route(async () => {
  await setRecording(true);
  return new Response(null, { status: 204 });
});
