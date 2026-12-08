import { setRecording } from "@/server/config/writes";
import { route } from "@/server/http/handler";

export const POST = route(async () => {
  await setRecording(false);
  return new Response(null, { status: 204 });
});
