import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { useDesignerStore } from "@/store/designer-store";

import type { TDesign } from "../model/design";
import { designSettingsSchema, type TDesignSettingsValues } from "../schemas/designer-schemas";

/** The design's name (saved when the field is left) and region (saved at once). */
export function useDesignSettingsForm(design: TDesign, onRenamed: (name: string) => void) {
  const rename = useDesignerStore((s) => s.rename);
  const setRegion = useDesignerStore((s) => s.setRegion);
  const form = useForm<TDesignSettingsValues>({ resolver: zodResolver(designSettingsSchema), mode: "onChange", defaultValues: { name: design.name, region: design.region } });

  const saveName = form.handleSubmit((values) => {
    if (values.name === design.name) return;
    if (!rename(design.name, values.name)) form.setError("name", { message: "A design with this name exists." });
    else onRenamed(values.name);
  });

  const chooseRegion = (region: TDesign["region"]) => {
    form.setValue("region", region);
    setRegion(design.name, region);
  };

  return { form, saveName, chooseRegion, errors: form.formState.errors };
}
