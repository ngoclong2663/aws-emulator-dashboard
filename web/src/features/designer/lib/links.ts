export const DESIGN_VIEWS = ["design", "diagram", "cost", "terraform"] as const;
export type TDesignView = (typeof DESIGN_VIEWS)[number];

export const DESIGNS_HREF = "/designer";

/** "/designer/view?name=shop", with "&view=diagram" for any tab but the first. */
export function designHref(name: string, view: TDesignView = "design"): string {
  const params = new URLSearchParams({ name });
  if (view !== "design") params.set("view", view);
  return `/designer/view?${params}`;
}

/** "shop.json", "shop.drawio", "shop-terraform.zip". */
export const fileName = (design: string, ext: "json" | "drawio" | "zip") => (ext === "zip" ? `${design}-terraform.zip` : `${design}.${ext}`);

/** Where the applied design shows: Resources by tag, Project = its name. */
export const appliedHref = (design: string) => `/resources?${new URLSearchParams({ key: "Project", value: design })}`;
