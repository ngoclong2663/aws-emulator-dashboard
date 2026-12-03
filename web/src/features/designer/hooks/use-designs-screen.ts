import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { downloadText } from "@/lib/download";
import { useDesignerStore, useDesignsLoaded } from "@/store/designer-store";

import { designJson, readDesign } from "../lib/design-file";
import { designHref, fileName } from "../lib/links";
import type { TDesign } from "../model/design";
import { EXAMPLE_DESIGN } from "../model/examples";

/** The saved designs, and opening, starting, downloading and deleting them. */
export function useDesignsScreen() {
  const router = useRouter();
  const loaded = useDesignsLoaded();
  const designs = useDesignerStore((s) => s.designs);
  const add = useDesignerStore((s) => s.add);
  const remove = useDesignerStore((s) => s.remove);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const addAndOpen = (design: TDesign) => {
    if (!add(design)) {
      toast.error(`A design named ${design.name} exists. Rename or delete it first.`);
      return;
    }
    router.push(designHref(design.name));
  };

  const openFile = async (file: File) => {
    const { design, error } = readDesign(await file.text());
    if (error !== null) toast.error(error);
    else addAndOpen(design);
  };

  return {
    loaded,
    designs,
    creating,
    setCreating,
    deleting,
    setDeleting,
    openFile,
    startExample: () => addAndOpen(EXAMPLE_DESIGN),
    download: (design: TDesign) => downloadText(fileName(design.name, "json"), designJson(design), "application/json"),
    confirmDelete: () => {
      if (deleting) {
        remove(deleting);
        toast.success(`Deleted design ${deleting}`);
      }
      setDeleting(null);
    },
    created: (name: string) => {
      setCreating(false);
      router.push(designHref(name));
    },
  };
}
