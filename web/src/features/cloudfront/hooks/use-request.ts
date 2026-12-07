import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";

import { requestApi } from "../api/cloudfront-api";
import { cloudfrontKeys } from "../query-keys";
import { requestFormSchema, type TRequestForm } from "../schemas/cloudfront-schemas";
import type { TRequestResult } from "../types";

/** The distribution answers only inside the emulator's container: then the command to run there. */
export type TUnreachable = { message: string; command: string };

/** Each reply is kept, newest first, so a Miss followed by a Hit shows the cache at work. */
export function useRequest(id: string, defaultRoot: string) {
  const client = useQueryClient();
  const [replies, setReplies] = useState<(TRequestResult & { at: number })[]>([]);
  const [unreachable, setUnreachable] = useState<TUnreachable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<TRequestForm>({ resolver: zodResolver(requestFormSchema), defaultValues: { path: `/${defaultRoot}` } });
  const send = form.handleSubmit(async ({ path }) => {
    setError(null);
    setUnreachable(null);
    try {
      const reply = await requestApi({ id, path });
      setReplies((all) => [{ ...reply, at: Date.now() }, ...all].slice(0, 6));
      void client.invalidateQueries({ queryKey: cloudfrontKeys.distribution(id) });
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "DISTRIBUTION_UNREACHABLE") setUnreachable({ message: err.message, command: String(err.details?.command ?? "") });
      else if (errorField(err) === "path") form.setError("path", { message: errorMessage(err, "Not a path") });
      else setError(errorMessage(err, "The request could not be sent"));
    }
  });
  return { form, send, replies, unreachable, error, errors: form.formState.errors, isSubmitting: form.formState.isSubmitting };
}
