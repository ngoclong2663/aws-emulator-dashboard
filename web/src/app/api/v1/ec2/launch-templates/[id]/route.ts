import { templateParamSchema } from "@/features/ec2/schemas/ec2-schemas";
import { getLaunchTemplate } from "@/server/ec2/catalog";
import { route } from "@/server/http/handler";

export const GET = route<{ id: string }>(async (_request, params) => Response.json(await getLaunchTemplate(templateParamSchema.parse(params).id)));
