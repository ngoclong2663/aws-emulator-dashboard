import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import type { TTagDesign } from "@/features/tags/types";
import { useDesignerStore } from "@/store/designer-store";

import { designHref } from "../lib/links";
import { checkDesign } from "../model/checks";
import { designNameSchema } from "../model/design";
import { tagToDesign } from "../model/from-tag";
import { fromTagSchema, type TFromTagValues } from "../schemas/designer-schemas";

/** The stack as a design, under the name in the form; creating saves it and opens it, cancelling goes back to the tag. */
export function useFromTagForm(stack: TTagDesign, defaultName: string, backHref: string) {
  const router = useRouter();
  const add = useDesignerStore((s) => s.add);
  const form = useForm<TFromTagValues>({ resolver: zodResolver(fromTagSchema), defaultValues: { name: defaultName } });
  const typed = useWatch({ control: form.control, name: "name" });
  // The name only sets the event bus's default source: an invalid one while typing keeps the default.
  const name = designNameSchema.safeParse(typed).success ? typed : defaultName;
  const result = useMemo(() => tagToDesign(stack, name), [stack, name]);
  const problems = useMemo(() => checkDesign(result.design), [result]);

  const handleSubmit = form.handleSubmit((values) => {
    const { design } = tagToDesign(stack, values.name);
    if (!add(design)) {
      form.setError("name", { message: "A design with this name exists." });
      return;
    }
    router.push(designHref(design.name));
  });

  return { form, handleSubmit, cancel: () => router.push(backHref), errors: form.formState.errors, result, problems };
}
