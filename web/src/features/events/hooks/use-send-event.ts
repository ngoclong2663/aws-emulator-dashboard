import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { errorField, errorMessage } from "@/lib/form-errors";

import { matchEventApi, sendEventApi } from "../api/events-api";
import { eventSchema, type TEventBody } from "../schemas/events-schemas";
import type { TMatch } from "../types";

const FIELDS = ["source", "detailType", "detail"] as const;

/** `sentId` is null when the rules were only checked. */
export type TOutcome = { bus: string; rules: TMatch[]; sentId: string | null };

/** The rules are asked about right before sending: what they counted until then is the baseline for new failures. */
export function useSendEvent(bus: string) {
  const [outcome, setOutcome] = useState<TOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<TEventBody>({ resolver: zodResolver(eventSchema), defaultValues: { bus, source: "", detailType: "", detail: "{}" } });
  const chosen = useWatch({ control: form.control, name: "bus" });

  const run = (send: boolean) =>
    form.handleSubmit(async (body) => {
      setError(null);
      setOutcome(null);
      try {
        const { rules } = await matchEventApi(body);
        const sentId = send ? (await sendEventApi(body)).eventId : null;
        setOutcome({ bus: body.bus, rules, sentId });
      } catch (err) {
        const field = FIELDS.find((f) => f === errorField(err));
        const message = errorMessage(err, send ? "The event could not be sent" : "The rules could not be checked");
        if (field) form.setError(field, { message });
        else setError(message);
      }
    });

  const chooseBus = (next: string) => {
    form.setValue("bus", next);
    setOutcome(null);
  };

  return { form, bus: chosen, chooseBus, check: run(false), send: run(true), outcome, error, errors: form.formState.errors, isSubmitting: form.formState.isSubmitting };
}
