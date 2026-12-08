import { machineQuerySchema, machineSchema } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listMachines } from "@/server/stepfunctions/machines";
import { deleteMachine, putMachine } from "@/server/stepfunctions/writes";

export const GET = route(async () => Response.json({ machines: await listMachines() }));

export const PUT = route(async (request) => Response.json(await putMachine(machineSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteMachine(machineQuerySchema.parse(queryOf(request)).arn);
  return new Response(null, { status: 204 });
});
