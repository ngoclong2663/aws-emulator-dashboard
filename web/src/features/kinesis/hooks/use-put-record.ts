import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { errorField, errorMessage } from "@/lib/form-errors";

import { putRecordApi } from "../api/kinesis-api";
import { putSchema } from "../schemas/kinesis-schemas";
import type { TPutResult } from "../types";

const FIELDS = ["partitionKey", "data", "explicitHashKey"] as const;

/** Each record put is kept, newest first, so a run of keys shows which shard took each. */
export function usePutRecord(stream: string) {
  const [puts, setPuts] = useState<(TPutResult & { partitionKey: string })[]>([]);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof putSchema>, unknown, z.output<typeof putSchema>>({ resolver: zodResolver(putSchema), defaultValues: { stream, partitionKey: "", data: "", explicitHashKey: "" } });
  const put = form.handleSubmit(async (body) => {
    setError(null);
    try {
      const result = await putRecordApi(body);
      setPuts((all) => [{ ...result, partitionKey: body.partitionKey }, ...all].slice(0, 20));
    } catch (err) {
      const field = FIELDS.find((f) => f === errorField(err));
      const message = errorMessage(err, "The record could not be put");
      if (field) form.setError(field, { message });
      else setError(message);
    }
  });
  return { form, put, puts, error, errors: form.formState.errors, isSubmitting: form.formState.isSubmitting };
}
