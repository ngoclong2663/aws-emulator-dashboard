"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { TagsField } from "@/components/console/TagsField";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { useCreateFunction } from "../hooks/use-create-function";
import { RUNTIME_LABELS, RUNTIMES } from "../schemas/lambda-schemas";
import { functionHref, LambdaNotice, linkClass, ROOT, ZipSourceFields } from "./parts";

export function CreateFunctionScreen() {
  const router = useRouter();
  const { form, runtime, variables, role: roleValue, roles, usable, code, chooseRuntime, submit, error, progress, errors, isSubmitting } = useCreateFunction((name) => router.push(functionHref(name)));
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[ROOT, { label: "Functions", href: "/lambda/functions" }, { label: "Create function" }]} />
      <h1 className="text-2xl leading-8 font-bold">Create function</h1>
      <LambdaNotice />
      <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-5">
        <ConsoleContainer title="Basic information">
          <div className="flex flex-col gap-4">
            <Field data-invalid={Boolean(errors.name)}>
              <FieldLabel htmlFor="fn-name">Function name</FieldLabel>
              <Input id="fn-name" autoComplete="off" spellCheck={false} placeholder="orders-api" {...form.register("name")} />
              <FieldDescription>Letters, digits, hyphens and underscores.</FieldDescription>
              <FieldError errors={[errors.name]} />
            </Field>
            <Field data-invalid={Boolean(errors.runtime)}>
              <FieldLabel>Runtime</FieldLabel>
              <ConsoleSelect label="Runtime" value={runtime} onChange={chooseRuntime} options={RUNTIMES.map((r) => ({ value: r, label: RUNTIME_LABELS[r] }))} className="w-64" />
              <FieldDescription>The emulator runs these four. Go, Java and other runtimes can&apos;t run here.</FieldDescription>
              <FieldError errors={[errors.runtime]} />
            </Field>
            <Field data-invalid={Boolean(errors.handler)}>
              <FieldLabel htmlFor="fn-handler">Handler</FieldLabel>
              <Input id="fn-handler" autoComplete="off" spellCheck={false} className="font-mono" {...form.register("handler")} />
              <FieldDescription>The file in the zip, then the function in it: lambda_function.lambda_handler is lambda_function.py.</FieldDescription>
              <FieldError errors={[errors.handler]} />
            </Field>
            <Field data-invalid={Boolean(errors.role)}>
              <FieldLabel>Execution role</FieldLabel>
              {usable.length ? (
                <ConsoleSelect
                  label="Execution role"
                  value={roleValue || "none"}
                  onChange={(v) => form.setValue("role", v === "none" ? "" : v, { shouldValidate: form.formState.isSubmitted })}
                  options={[{ value: "none", label: "Choose a role" }, ...usable.map((r) => ({ value: r.arn, label: r.name }))]}
                  className="w-full max-w-md"
                />
              ) : (
                <ConsoleAlert type="warning" title={roles.isPending ? "Reading roles…" : "No role lets Lambda use it"}>
                  {roles.isPending ? null : (
                    <>
                      Create one in{" "}
                      <Link href="/iam/roles" className={linkClass}>
                        IAM roles
                      </Link>{" "}
                      whose trust policy allows lambda.amazonaws.com.
                    </>
                  )}
                </ConsoleAlert>
              )}
              <FieldDescription>Its permissions are what the function may do. To write a log, it needs AWSLambdaBasicExecutionRole or the same rights.</FieldDescription>
              <FieldError errors={[errors.role]} />
            </Field>
          </div>
        </ConsoleContainer>

        <ConsoleContainer title="Code">
          <ZipSourceFields code={code} idPrefix="fn" />
        </ConsoleContainer>

        <ConsoleContainer title="Settings">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-4">
              <Field data-invalid={Boolean(errors.memoryMb)} className="w-44">
                <FieldLabel htmlFor="fn-memory">Memory (MB)</FieldLabel>
                <Input id="fn-memory" type="number" inputMode="numeric" min={128} max={10240} {...form.register("memoryMb", { valueAsNumber: true })} />
                <FieldError errors={[errors.memoryMb]} />
              </Field>
              <Field data-invalid={Boolean(errors.timeoutSeconds)} className="w-44">
                <FieldLabel htmlFor="fn-timeout">Timeout (seconds)</FieldLabel>
                <Input id="fn-timeout" type="number" inputMode="numeric" min={1} max={900} {...form.register("timeoutSeconds", { valueAsNumber: true })} />
                <FieldError errors={[errors.timeoutSeconds]} />
              </Field>
            </div>
            <Field data-invalid={Boolean(errors.description)}>
              <FieldLabel htmlFor="fn-description">Description</FieldLabel>
              <Input id="fn-description" autoComplete="off" {...form.register("description")} />
              <FieldError errors={[errors.description]} />
            </Field>
            <Field data-invalid={Boolean(errors.variables)}>
              <FieldLabel>Environment variables</FieldLabel>
              <TagsField tags={variables} onChange={(next) => form.setValue("variables", next)} noun="variable" addLabel="Add variable" />
              <FieldDescription>A name starts with a letter, then letters, digits or underscores. At most 4 KB together.</FieldDescription>
              <FieldError errors={[errors.variables as { message?: string } | undefined]} />
            </Field>
          </div>
        </ConsoleContainer>

        {error ? (
          <ConsoleAlert type="error" title="The function wasn't created">
            {error}
          </ConsoleAlert>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {progress !== null && progress < 1 ? <span className="num text-counter">Uploading {Math.round(progress * 100)}%</span> : null}
          <ConsoleButton type="button" onClick={() => router.push("/lambda/functions")} disabled={isSubmitting}>
            Cancel
          </ConsoleButton>
          <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? "Creating…" : "Create function"}
          </ConsoleButton>
        </div>
      </form>
    </PageContent>
  );
}
