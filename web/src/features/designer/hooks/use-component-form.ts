import { useEffect, useMemo } from "react";
import { type Resolver, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { useDesignerStore } from "@/store/designer-store";

import { componentNameSchema, optionSchemas, type TComponent, type TOptions } from "../model/design";

export type TComponentValues = { name: string; options: Record<string, unknown> };

/**
 * A component's form. Every valid change is saved to the design at once (there is no Save
 * button), so the diagram and the checks follow the form. A name another component has is an
 * error of the form; the options are still saved.
 */
export function useComponentForm(designName: string, component: TComponent) {
  const updateComponent = useDesignerStore((s) => s.updateComponent);
  const { schema, nameSchema, optionsSchema } = useMemo(() => {
    const free = (name: string) => {
      const design = useDesignerStore.getState().designs.find((s) => s.design.name === designName)?.design;
      return !design?.components.some((c) => c.id !== component.id && c.name === name);
    };
    const nameSchema = componentNameSchema.refine(free, "Another component has this name.");
    const optionsSchema = optionSchemas[component.kind];
    return { schema: z.object({ name: nameSchema, options: optionsSchema }), nameSchema, optionsSchema };
  }, [designName, component.id, component.kind]);
  const form = useForm<TComponentValues>({
    resolver: zodResolver(schema) as unknown as Resolver<TComponentValues>,
    mode: "onChange",
    defaultValues: { name: component.name, options: component.options as Record<string, unknown> },
  });

  useEffect(
    () =>
      form.subscribe({
        formState: { values: true },
        callback: ({ values }) => {
          const options = optionsSchema.safeParse(values.options);
          if (!options.success) return;
          const name = nameSchema.safeParse(values.name);
          updateComponent(designName, component.id, name.success ? { name: name.data, options: options.data as TOptions } : { options: options.data as TOptions });
        },
      }),
    [form, nameSchema, optionsSchema, designName, component.id, updateComponent],
  );

  // Removing the component a parameter refers to clears the reference in the design: the form follows.
  const refersTo = component.kind === "parameter" ? component.options.refersTo : undefined;
  useEffect(() => {
    if (refersTo === null && form.getValues("options.refersTo") !== null) form.setValue("options.refersTo", null);
  }, [refersTo, form]);

  return { form, errors: form.formState.errors };
}
