import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";

import {
  createParameterFormSchema,
  updateParameterFormSchema,
  type TCreateParameterBody,
  type TCreateParameterValues,
  type TUpdateParameterBody,
  type TUpdateParameterValues,
} from "../schemas/ssm-schemas";
import { useCreateParameter, useUpdateParameter } from "./use-parameters";

const isTooLarge = (err: unknown) => err instanceof ApiClientError && err.code === "PARAMETER_TOO_LARGE";

export function useCreateParameterForm(onCreated: (name: string) => void) {
  const mutation = useCreateParameter();
  const form = useForm<TCreateParameterValues, unknown, TCreateParameterBody>({
    resolver: zodResolver(createParameterFormSchema),
    defaultValues: { name: "", type: "String", tier: "Standard", value: "", description: "", tags: [] },
  });
  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync(values);
      form.reset();
      onCreated(values.name);
    } catch (err) {
      const field = isTooLarge(err) || errorField(err) === "value" ? "value" : "name";
      form.setError(field, { message: errorMessage(err, "The parameter could not be created") });
    }
  });
  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}

export function useEditParameterForm(name: string, initial: TUpdateParameterValues, onSaved: (version: number) => void) {
  const mutation = useUpdateParameter(name);
  const form = useForm<TUpdateParameterValues, unknown, TUpdateParameterBody>({
    resolver: zodResolver(updateParameterFormSchema),
    defaultValues: initial,
  });
  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      onSaved((await mutation.mutateAsync(values)).version);
    } catch (err) {
      form.setError("value", { message: errorMessage(err, "The parameter could not be saved") });
    }
  });
  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}
