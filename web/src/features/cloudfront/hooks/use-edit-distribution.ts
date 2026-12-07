import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { errorMessage } from "@/lib/form-errors";

import { editFormSchema, type TEditForm } from "../schemas/cloudfront-schemas";
import type { TDistributionDetails } from "../types";
import { useUpdateDistribution } from "./use-cloudfront";

/** Only what changed is sent, with the ETag CloudFront wants, so a change made meanwhile isn't overwritten. */
export function useEditDistribution(d: TDistributionDetails, onDone: () => void) {
  const update = useUpdateDistribution(d.id);
  const [problem, setProblem] = useState<string | null>(null);
  const form = useForm<TEditForm, unknown, z.output<typeof editFormSchema>>({
    resolver: zodResolver(editFormSchema),
    defaultValues: { enabled: d.enabled, geoType: d.geo.type, countries: d.geo.countries.join(", ") },
  });
  const submit = form.handleSubmit(({ enabled, geo }) => {
    setProblem(null);
    const geoChanged = geo.type !== d.geo.type || geo.countries.join() !== d.geo.countries.join();
    const body = { id: d.id, ...(enabled !== d.enabled ? { enabled } : {}), ...(geoChanged ? { geo } : {}) };
    if (Object.keys(body).length === 1) return onDone();
    update.mutate(body, { onSuccess: onDone, onError: (err) => setProblem(errorMessage(err, "CloudFront refused the change")) });
  });
  /** The countries' error comes under "geo.countries", from the API's schema the form ends in. */
  const errors = form.formState.errors as { geo?: { message?: string; countries?: { message?: string } } };
  return { form, submit, countriesError: errors.geo?.countries?.message ?? errors.geo?.message, problem, pending: update.isPending };
}
