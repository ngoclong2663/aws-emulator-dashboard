export const DESIGN_VIEWS = ["design", "diagram", "cost", "terraform"] as const;
export type TDesignView = (typeof DESIGN_VIEWS)[number];

export const DESIGNS_HREF = "/designer";

/** "/designer/view?name=shop", with "&view=diagram" for any tab but the first; `keep`: more parameters (a course lab's). */
export function designHref(name: string, view: TDesignView = "design", keep: Record<string, string> = {}): string {
  const params = new URLSearchParams({ name });
  if (view !== "design") params.set("view", view);
  for (const [k, v] of Object.entries(keep)) params.set(k, v);
  return `/designer/view?${params}`;
}

/** "shop.json", "shop.drawio", "shop-terraform.zip". */
export const fileName = (design: string, ext: "json" | "drawio" | "zip") => (ext === "zip" ? `${design}-terraform.zip` : `${design}.${ext}`);

/** Resources by tag, Key = Value. */
export const taggedHref = (key: string, value: string) => `/resources?${new URLSearchParams({ key, value })}`;

/** Where the applied design shows: Resources by tag, Project = its name. */
export const appliedHref = (design: string) => taggedHref("Project", design);

/** "Open as a design": the tagged stack Key = Value read back as a design. */
export const fromTagHref = (key: string, value: string) => `/designer/from-tag?${new URLSearchParams({ key, value })}`;
