import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { useDesignerStore } from "@/store/designer-store";

import { designFromTemplate } from "../model/templates";
import { createDesignSchema, type TCreateDesignValues } from "../schemas/designer-schemas";

export function useCreateDesignForm(onCreated: (name: string) => void) {
  const add = useDesignerStore((s) => s.add);
  const form = useForm<TCreateDesignValues>({ resolver: zodResolver(createDesignSchema), defaultValues: { name: "", region: "us-east-1", template: "empty" } });
  const handleSubmit = form.handleSubmit((values) => {
    if (!add(designFromTemplate(values.template, values.name, values.region))) {
      form.setError("name", { message: "A design with this name exists." });
      return;
    }
    onCreated(values.name);
  });
  return { form, handleSubmit, errors: form.formState.errors };
}
