import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { errorMessage } from "@/lib/form-errors";

import { healthCheckFormSchema, type THealthCheckForm } from "../schemas/route53-schemas";
import { useCreateHealthCheck } from "./use-route53";

const DEFAULTS: THealthCheckForm = { name: "", type: "HTTP", host: "", port: "", path: "/", interval: "30", failureThreshold: "3", children: [], healthThreshold: "", inverted: false };

export function useHealthCheckForm(onDone: (id: string) => void) {
  const create = useCreateHealthCheck();
  const [problem, setProblem] = useState<string | null>(null);
  const form = useForm<THealthCheckForm, unknown, z.output<typeof healthCheckFormSchema>>({ resolver: zodResolver(healthCheckFormSchema), defaultValues: DEFAULTS });
  const submit = form.handleSubmit((body) => {
    setProblem(null);
    create.mutate(body, { onSuccess: ({ id }) => onDone(id), onError: (err) => setProblem(errorMessage(err, "Route 53 refused the health check")) });
  });
  /** The address's error comes as "ip" (or "domain"): it is shown under the one host field. */
  const errors = form.formState.errors as Partial<Record<string, { message?: string }>>;
  return { form, submit, errors, problem, pending: create.isPending };
}
