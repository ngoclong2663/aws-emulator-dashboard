import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { useDesignerStore } from "@/store/designer-store";

import { emptyDesign } from "../model/design";
import { designSettingsSchema, type TDesignSettingsValues } from "../schemas/designer-schemas";

export function useCreateDesignForm(onCreated: (name: string) => void) {
  const add = useDesignerStore((s) => s.add);
  const form = useForm<TDesignSettingsValues>({ resolver: zodResolver(designSettingsSchema), defaultValues: { name: "", region: "us-east-1" } });
  const handleSubmit = form.handleSubmit((values) => {
    if (!add(emptyDesign(values.name, values.region))) {
      form.setError("name", { message: "A design with this name exists." });
      return;
    }
    onCreated(values.name);
  });
  return { form, handleSubmit, errors: form.formState.errors };
}
