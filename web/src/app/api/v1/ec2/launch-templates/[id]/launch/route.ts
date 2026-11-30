import { launchFromTemplateSchema, templateParamSchema } from "@/features/ec2/schemas/ec2-schemas";
import { launchFromTemplate } from "@/server/ec2/launch";
import { readJson, route } from "@/server/http/handler";

export const POST = route<{ id: string }>(async (request, params) => {
  const { id } = templateParamSchema.parse(params);
  return Response.json(await launchFromTemplate(id, launchFromTemplateSchema.parse(await readJson(request))), { status: 201 });
});
