import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { downloadText } from "@/lib/download";
import { useDesignerStore, useDesignsLoaded } from "@/store/designer-store";

import { designJson } from "../lib/design-file";
import { designHref, DESIGNS_HREF, fileName, type TDesignView } from "../lib/links";

/** One design, from the URL's name; its tab is in the URL too. `keep`: other URL parameters to keep (a course lab's). */
export function useDesignScreen(name: string, view: TDesignView, keep: Record<string, string> = {}) {
  const router = useRouter();
  const loaded = useDesignsLoaded();
  // Renamed here: the store has the new name before the URL does.
  const [renamedTo, setRenamedTo] = useState<string | null>(null);
  const stored = useDesignerStore((s) => s.designs.find((d) => d.design.name === name) ?? s.designs.find((d) => d.design.name === renamedTo));
  const remove = useDesignerStore((s) => s.remove);
  const [deleting, setDeleting] = useState(false);
  const design = stored?.design ?? null;

  return {
    loaded,
    design,
    deleting,
    setDeleting,
    chooseView: (next: TDesignView) => router.replace(designHref(name, next, keep), { scroll: false }),
    renamed: (next: string) => {
      setRenamedTo(next);
      router.replace(designHref(next, view, keep), { scroll: false });
    },
    download: () => design && downloadText(fileName(design.name, "json"), designJson(design), "application/json"),
    confirmDelete: () => {
      remove(name);
      toast.success(`Deleted design ${name}`);
      router.push(DESIGNS_HREF);
    },
    backToList: () => router.push(DESIGNS_HREF),
  };
}
