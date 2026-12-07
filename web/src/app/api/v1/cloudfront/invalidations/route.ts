import { invalidationSchema } from "@/features/cloudfront/schemas/cloudfront-schemas";
import { createInvalidation } from "@/server/cloudfront/distributions";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await createInvalidation(invalidationSchema.parse(await readJson(request))), { status: 201 }));
