import { z } from "zod";

import { designNameSchema, REGIONS } from "../model/design";
import { TEMPLATE_IDS, TEMPLATES } from "../model/templates";

export const designSettingsSchema = z.object({ name: designNameSchema, region: z.enum(REGIONS) });
export type TDesignSettingsValues = z.infer<typeof designSettingsSchema>;

export const createDesignSchema = designSettingsSchema.extend({ template: z.enum(TEMPLATE_IDS) });
export type TCreateDesignValues = z.infer<typeof createDesignSchema>;

export const REGION_OPTIONS = REGIONS.map((r) => ({ value: r, label: r }));
export const TEMPLATE_OPTIONS: { value: TCreateDesignValues["template"]; label: string }[] = [
  { value: "empty", label: "Empty design" },
  ...TEMPLATES.map((t) => ({ value: t.id as TCreateDesignValues["template"], label: t.label })),
];

export const fromTagSchema = z.object({ name: designNameSchema });
export type TFromTagValues = z.infer<typeof fromTagSchema>;
