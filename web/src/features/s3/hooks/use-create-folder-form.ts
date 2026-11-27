import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { ApiClientError } from "@/lib/api-client";

import { createFolderSchema, type TCreateFolderValues } from "../schemas/s3-schemas";
import { useCreateFolder } from "./use-object-mutations";

export function useCreateFolderForm(bucket: string, prefix: string, onCreated: (key: string) => void) {
  const mutation = useCreateFolder(bucket);
  const form = useForm<TCreateFolderValues>({
    resolver: zodResolver(createFolderSchema),
    defaultValues: { name: "" },
  });

  const handleSubmit = form.handleSubmit(async ({ name }) => {
    const key = `${prefix}${name}/`;
    try {
      await mutation.mutateAsync(key);
      form.reset();
      onCreated(key);
    } catch (err) {
      form.setError("name", {
        message: err instanceof ApiClientError ? err.message : "The folder could not be created",
      });
    }
  });

  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}
