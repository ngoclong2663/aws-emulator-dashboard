import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { functionTestFormSchema, type TFunctionTestForm } from "../schemas/cloudfront-schemas";
import { useTestFunction } from "./use-cloudfront";

/** Runs a function's development stage on a made-up viewer event. */
export function useFunctionTest(names: string[]) {
  const test = useTestFunction();
  const form = useForm<TFunctionTestForm, unknown, z.output<typeof functionTestFormSchema>>({
    resolver: zodResolver(functionTestFormSchema),
    defaultValues: { name: names[0] ?? "", event: "viewer-request", method: "GET", uri: "/" },
  });
  const submit = form.handleSubmit((body) => test.mutate(body));
  return { form, submit, errors: form.formState.errors, result: test.data, error: test.error, pending: test.isPending };
}
