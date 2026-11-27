import "server-only";

import { z } from "zod";

export const queueParamSchema = z.object({ name: z.string().min(1).max(80) });
