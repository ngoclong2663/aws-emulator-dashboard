import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";

import { errorField, errorMessage } from "@/lib/form-errors";

import { testRecordApi } from "../api/route53-api";
import { viewerOf } from "../lib/viewers";
import { testFormSchema, type TTestForm } from "../schemas/route53-schemas";

/** Each answer is asked fresh: the emulator's weighted answers change from one query to the next. */
export function useTestRecord(zoneId: string, zoneName: string) {
  const test = useMutation({ mutationFn: testRecordApi });
  const form = useForm<TTestForm>({ resolver: zodResolver(testFormSchema), defaultValues: { name: zoneName, type: "A", country: "US" } });
  const submit = form.handleSubmit((f) =>
    test.mutate(
      { zoneId, name: f.name, type: f.type, country: f.country, region: viewerOf(f.country)?.region },
      { onError: (err) => errorField(err) === "name" && form.setError("name", { message: errorMessage(err, "Not a name in this zone") }) },
    ),
  );
  return { form, submit, errors: form.formState.errors, result: test.data, error: errorField(test.error) === "name" ? null : test.error, pending: test.isPending };
}
