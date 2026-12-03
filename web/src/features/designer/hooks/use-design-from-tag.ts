import { useQuery } from "@tanstack/react-query";

import { useDesignerStore, useDesignsLoaded } from "@/store/designer-store";

import { fetchTagDesign } from "../api/designer-api";
import { designNameFrom } from "../model/from-tag";
import { designerKeys } from "../query-keys";

/** A name for the design that no saved design has: "tf-demo", then "tf-demo-2". */
function freeDesignName(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base.slice(0, 32 - String(n).length - 1).replace(/-+$/u, "")}-${n}`;
    if (!taken.has(name)) return name;
  }
}

/** The tagged stack Key = Value, read for the designer, and a free name for its design. */
export function useDesignFromTag(tagKey: string, tagValue: string | null) {
  const loaded = useDesignsLoaded();
  const designs = useDesignerStore((s) => s.designs);
  const stack = useQuery({
    queryKey: designerKeys.fromTag(tagKey, tagValue ?? ""),
    queryFn: () => fetchTagDesign(tagKey, tagValue ?? ""),
    enabled: Boolean(tagKey) && tagValue !== null,
  });
  const taken = new Set(designs.map((d) => d.design.name));
  return { loaded, stack, defaultName: freeDesignName(designNameFrom(tagValue ?? ""), taken) };
}
