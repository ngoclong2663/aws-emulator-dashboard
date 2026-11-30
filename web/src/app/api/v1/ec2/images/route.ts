import { imagesQuerySchema } from "@/features/ec2/schemas/ec2-schemas";
import { listImages } from "@/server/ec2/catalog";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await listImages(imagesQuerySchema.parse(queryOf(request)).search)));
