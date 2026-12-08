import { bucketPolicySchema } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import { addBucketPolicy } from "@/server/cloudtrail/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await addBucketPolicy(bucketPolicySchema.parse(await readJson(request)))));
