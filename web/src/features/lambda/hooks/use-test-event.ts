import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { useInvoke } from "./use-lambda";

const testSchema = z.object({
  event: z.string().refine((text) => {
    try {
      JSON.parse(text);
      return true;
    } catch {
      return false;
    }
  }, "Enter JSON, such as {} or {\"order\": 1}"),
});

type TTestForm = z.infer<typeof testSchema>;

/** Calls the function with a JSON event. The result is forgotten when the page is left. */
export function useTestEvent(name: string) {
  const invoke = useInvoke(name);
  const form = useForm<TTestForm>({ resolver: zodResolver(testSchema), defaultValues: { event: "{}" } });
  const run = form.handleSubmit((values) => invoke.mutate(JSON.parse(values.event) as unknown));
  return { form, run, invoke, errors: form.formState.errors };
}
