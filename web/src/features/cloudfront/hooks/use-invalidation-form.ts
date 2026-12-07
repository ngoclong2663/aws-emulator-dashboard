import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { errorMessage } from "@/lib/form-errors";

import { invalidationFormSchema, type TInvalidationForm } from "../schemas/cloudfront-schemas";
import { useInvalidate } from "./use-cloudfront";

export function useInvalidationForm(id: string) {
  const invalidate = useInvalidate(id);
  const form = useForm<TInvalidationForm, unknown, z.output<typeof invalidationFormSchema>>({ resolver: zodResolver(invalidationFormSchema), defaultValues: { paths: "/*" } });
  const submit = form.handleSubmit(({ paths }) => invalidate.mutate({ id, paths }, { onError: (err) => form.setError("paths", { message: errorMessage(err, "CloudFront refused the invalidation") }) }));
  return { form, submit, errors: form.formState.errors, pending: invalidate.isPending };
}
