import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { ApiClientError } from "@/lib/api-client";

import { createTableSchema, type TCreateTableValues } from "../schemas/dynamodb-schemas";
import { useCreateTable } from "./use-tables";

export function useCreateTableForm(onCreated: (name: string) => void) {
  const mutation = useCreateTable();
  const form = useForm<TCreateTableValues>({
    resolver: zodResolver(createTableSchema),
    defaultValues: { name: "", partitionKey: { name: "", type: "S" }, sortKey: { name: "", type: "S" } },
  });

  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync({
        name: values.name,
        partitionKey: values.partitionKey,
        sortKey: values.sortKey.name ? values.sortKey : null,
      });
      form.reset();
      onCreated(values.name);
    } catch (err) {
      form.setError("name", { message: err instanceof ApiClientError ? err.message : "The table could not be created" });
    }
  });

  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}
