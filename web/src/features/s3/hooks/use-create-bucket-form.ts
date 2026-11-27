import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { ApiClientError } from "@/lib/api-client";

import { createBucketSchema, type TCreateBucketValues } from "../schemas/s3-schemas";
import { useCreateBucket } from "./use-bucket-mutations";

export function useCreateBucketForm(onCreated: (name: string) => void) {
  const mutation = useCreateBucket();
  const form = useForm<TCreateBucketValues>({
    resolver: zodResolver(createBucketSchema),
    defaultValues: { name: "" },
  });

  const handleSubmit = form.handleSubmit(async ({ name }) => {
    try {
      await mutation.mutateAsync(name);
      form.reset();
      onCreated(name);
    } catch (err) {
      form.setError("name", {
        message: err instanceof ApiClientError ? err.message : "The bucket could not be created",
      });
    }
  });

  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}
