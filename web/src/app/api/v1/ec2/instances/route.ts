import { launchSchema } from "@/features/ec2/schemas/ec2-schemas";
import { listInstances } from "@/server/ec2/instances";
import { launch } from "@/server/ec2/launch";
import { readJson, route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ instances: await listInstances() }));

export const POST = route(async (request) => Response.json(await launch(launchSchema.parse(await readJson(request))), { status: 201 }));
