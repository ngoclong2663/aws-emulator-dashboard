import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { errorField, errorMessage } from "@/lib/form-errors";

import { publishApi } from "../api/sns-api";
import { publishSchema } from "../schemas/sns-schemas";
import type { TPublished, TTopicCounts } from "../types";

type TPublishForm = z.input<typeof publishSchema>;
type TPublishValues = z.output<typeof publishSchema>;
const FIELDS = ["message", "subject", "groupId", "deduplicationId"] as const;

/** `before`: the topic's counts right before publishing, to tell this message's deliveries from earlier ones. */
export type TPublishOutcome = TPublished & { before: TTopicCounts };

export function usePublish(topicArn: string, counts: () => TTopicCounts | undefined) {
  const [outcome, setOutcome] = useState<TPublishOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<TPublishForm, unknown, TPublishValues>({ resolver: zodResolver(publishSchema), defaultValues: { topicArn, message: "", subject: "", attributes: [], groupId: "", deduplicationId: "" } });
  const attributes = useFieldArray({ control: form.control, name: "attributes" });

  const publish = form.handleSubmit(async (values) => {
    setError(null);
    const before = counts() ?? { published: null, delivered: null, failed: null };
    try {
      setOutcome({ ...(await publishApi(values)), before });
    } catch (err) {
      const field = FIELDS.find((f) => f === errorField(err));
      const message = errorMessage(err, "The message could not be published");
      if (field) form.setError(field, { message });
      else setError(message);
    }
  });

  return {
    form,
    attributes,
    addAttribute: () => attributes.append({ name: "", type: "String", value: "" }),
    publish,
    outcome,
    error,
    errors: form.formState.errors,
    isSubmitting: form.formState.isSubmitting,
  };
}
