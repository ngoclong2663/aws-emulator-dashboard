import { z } from "zod";

import { designNameSchema, REGIONS } from "../model/design";

export const designSettingsSchema = z.object({ name: designNameSchema, region: z.enum(REGIONS) });
export type TDesignSettingsValues = z.infer<typeof designSettingsSchema>;

export const REGION_OPTIONS = REGIONS.map((r) => ({ value: r, label: r }));
