import { instanceParamSchema } from "@/features/ec2/schemas/ec2-schemas";
import { getInstance } from "@/server/ec2/instances";
import { route } from "@/server/http/handler";

export const GET = route<{ id: string }>(async (_request, params) => Response.json(await getInstance(instanceParamSchema.parse(params).id)));
