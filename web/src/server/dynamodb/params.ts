import "server-only";

import { z } from "zod";

export const tableParamSchema = z.object({ table: z.string().min(1).max(255) });
