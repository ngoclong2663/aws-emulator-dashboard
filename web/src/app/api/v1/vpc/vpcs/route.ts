import { createVpcSchema } from "@/features/vpc/schemas/vpc-schemas";
import { readJson, route } from "@/server/http/handler";
import { createVpc } from "@/server/vpc/create";
import { listVpcs } from "@/server/vpc/topology";

export const GET = route(async () => Response.json({ vpcs: await listVpcs() }));

export const POST = route(async (request) => {
  const body = createVpcSchema.parse(await readJson(request));
  return Response.json(await createVpc(body), { status: 201 });
});
