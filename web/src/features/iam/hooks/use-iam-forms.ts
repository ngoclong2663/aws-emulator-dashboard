import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { ApiClientError } from "@/lib/api-client";

import { POLICY_TEMPLATE, TRUST_TEMPLATE } from "../lib/policy-text";
import {
  createPolicySchema,
  createRoleSchema,
  createUserSchema,
  type TCreatePolicyValues,
  type TCreateRoleValues,
  type TCreateUserValues,
} from "../schemas/iam-schemas";
import { useCreatePolicy, useCreateRole, useCreateUser } from "./use-iam-mutations";

const message = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

export function useCreateUserForm(onCreated: (name: string) => void) {
  const mutation = useCreateUser();
  const form = useForm<TCreateUserValues>({ resolver: zodResolver(createUserSchema), defaultValues: { name: "", path: "/" } });
  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync({ name: values.name, path: values.path || "/" });
      form.reset();
      onCreated(values.name);
    } catch (err) {
      form.setError("name", { message: message(err, "The user could not be created") });
    }
  });
  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}

export function useCreateRoleForm(onCreated: (name: string) => void) {
  const mutation = useCreateRole();
  const form = useForm<TCreateRoleValues>({
    resolver: zodResolver(createRoleSchema),
    defaultValues: { name: "", description: "", trustPolicy: TRUST_TEMPLATE },
  });
  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync({ name: values.name, description: values.description ?? "", trustPolicy: values.trustPolicy });
      form.reset();
      onCreated(values.name);
    } catch (err) {
      form.setError("trustPolicy", { message: message(err, "The role could not be created") });
    }
  });
  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}

export function useCreatePolicyForm(onCreated: (arn: string) => void) {
  const mutation = useCreatePolicy();
  const form = useForm<TCreatePolicyValues>({
    resolver: zodResolver(createPolicySchema),
    defaultValues: { name: "", description: "", document: POLICY_TEMPLATE },
  });
  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      const { arn } = await mutation.mutateAsync({ name: values.name, description: values.description ?? "", document: values.document });
      form.reset();
      onCreated(arn);
    } catch (err) {
      form.setError("document", { message: message(err, "The policy could not be created") });
    }
  });
  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}
