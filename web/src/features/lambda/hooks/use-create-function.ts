import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";

import { useRoles } from "@/features/iam/hooks/use-iam-queries";
import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";

import { createFunctionApi } from "../api/lambda-api";
import { lambdaKeys } from "../query-keys";
import { createFormSchema, DEFAULT_HANDLERS, environmentOf, RUNTIMES, type TCreateForm } from "../schemas/lambda-schemas";
import { CODE_ERRORS, useZipSource } from "./use-zip-source";

type TField = keyof TCreateForm;
const FIELDS: TField[] = ["name", "runtime", "handler", "role", "memoryMb", "timeoutSeconds", "description", "variables"];
/** The API's field names and codes, as the form's fields. */
const FIELD_OF: Record<string, TField> = { environment: "variables", FUNCTION_ALREADY_EXISTS: "name", ROLE_NOT_USABLE: "role", HANDLER_NOT_IN_ZIP: "handler", RUNTIME_NOT_SUPPORTED: "runtime" };

export function useCreateFunction(onCreated: (name: string) => void) {
  const client = useQueryClient();
  const roles = useRoles();
  const code = useZipSource();
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const form = useForm<TCreateForm>({
    resolver: zodResolver(createFormSchema),
    defaultValues: { name: "", runtime: "python3.13", handler: DEFAULT_HANDLERS["python3.13"], role: "", memoryMb: 128, timeoutSeconds: 3, description: "", variables: [] },
  });
  const runtime = useWatch({ control: form.control, name: "runtime" });
  const variables = useWatch({ control: form.control, name: "variables" });
  const role = useWatch({ control: form.control, name: "role" });
  /** Roles that let Lambda use them. */
  const usable = (roles.data?.roles ?? []).filter((r) => r.trustedEntities.includes("lambda.amazonaws.com"));

  /** The handler follows the runtime until it is changed by hand. */
  const chooseRuntime = (next: (typeof RUNTIMES)[number]) => {
    const handler = form.getValues("handler");
    const suggested = Object.values(DEFAULT_HANDLERS).includes(handler);
    form.setValue("runtime", next);
    if (suggested || !handler) form.setValue("handler", DEFAULT_HANDLERS[next]);
  };

  /** The code is checked with the fields, so that every problem shows at once. */
  const checkCode = () => {
    const problem = code.problem();
    if (problem) code.setError(problem);
    return problem;
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    const named = values.variables.filter((v) => v.key.trim() || v.value);
    const environment = Object.fromEntries(named.map((v) => [v.key.trim(), v.value]));
    const checked = environmentOf(named.length ? JSON.stringify(environment) : "");
    if ("problem" in checked) form.setError("variables", { message: checked.problem.message });
    const codeProblem = checkCode();
    if ("problem" in checked || codeProblem) return;
    const body = new FormData();
    for (const [k, v] of Object.entries({ name: values.name, runtime: values.runtime, handler: values.handler, role: values.role, memoryMb: String(values.memoryMb), timeoutSeconds: String(values.timeoutSeconds), description: values.description })) body.set(k, v);
    if (named.length) body.set("environment", JSON.stringify(environment));
    code.appendTo(body);
    try {
      setProgress(0);
      const created = await createFunctionApi(body, (loaded, total) => setProgress(total ? loaded / total : null));
      await client.invalidateQueries({ queryKey: lambdaKeys.functions() });
      // Next.js keeps the page that was left: a filled form, values that may be secrets included, would stay in it.
      form.reset();
      code.reset();
      onCreated(created.name);
    } catch (err) {
      const reason = err instanceof ApiClientError ? err.code : "";
      const field = FIELD_OF[reason] ?? FIELD_OF[errorField(err) ?? ""] ?? FIELDS.find((f) => f === errorField(err));
      const message = errorMessage(err, "The function could not be created");
      if (CODE_ERRORS.has(reason)) code.setError(message);
      else if (field) form.setError(field, { message });
      else setError(message);
    } finally {
      setProgress(null);
    }
  }, checkCode);

  return { form, runtime, variables, role, roles, usable, code, chooseRuntime, submit, error, progress, errors: form.formState.errors, isSubmitting: form.formState.isSubmitting };
}
