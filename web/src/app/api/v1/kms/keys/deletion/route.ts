import { deletionSchema, keyQuerySchema } from "@/features/kms/schemas/kms-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { cancelDeletion, scheduleDeletion } from "@/server/kms/keys";

export const POST = route(async (request) => Response.json(await scheduleDeletion(deletionSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => Response.json(await cancelDeletion(keyQuerySchema.parse(queryOf(request)).id)));
