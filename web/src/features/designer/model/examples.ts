import type { TDesign } from "./design";
import { designFromTemplate } from "./templates";

/** The tf-demo stack (infra/terraform-example) as a design, under another name so it never meets the applied one. */
export const EXAMPLE_DESIGN: TDesign = designFromTemplate("tf-demo", "shop", "us-east-1");
