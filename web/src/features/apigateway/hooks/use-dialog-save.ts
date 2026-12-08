import { useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";

import { errorField, errorMessage } from "@/lib/form-errors";

import { issuesOf } from "../lib/form";

type TMutation<TBody, TResult> = { mutate: (body: TBody, opts: { onSuccess: (r: TResult) => void; onError: (e: unknown) => void }) => void; isPending: boolean };

/**
 * A dialog's save: checks the body with its schema (every problem at once), sends it,
 * and puts a refusal next to its field or above the form.
 */
export function useDialogSave<TBody, TResult>(mutation: TMutation<TBody, TResult>, refused: string) {
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const save = (schema: z.ZodType, body: unknown, done: { toast: (r: TResult) => string; then: (r: TResult) => void }) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) return setIssues(issuesOf(parsed.error));
    setIssues({});
    setProblem(null);
    // The schema's output fills defaults in; it is a valid body.
    mutation.mutate(parsed.data as TBody, {
      onSuccess: (r) => {
        toast.success(done.toast(r));
        done.then(r);
      },
      onError: (e) => {
        const field = errorField(e);
        if (field) setIssues({ [field]: errorMessage(e, refused) });
        else setProblem(errorMessage(e, refused));
      },
    });
  };
  return { issues, setIssues, problem, save, pending: mutation.isPending };
}
