"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { useCreatePolicyForm, useCreateRoleForm, useCreateUserForm } from "../hooks/use-iam-forms";
import { policyHref } from "./PermissionsPanel";

type ShellProps = {
  open: boolean;
  setOpen: (open: boolean) => void;
  onReset: () => void;
  trigger: string;
  title: string;
  description: ReactNode;
  submitLabel: string;
  isSubmitting: boolean;
  onSubmit: () => void;
  wide?: boolean;
  children: ReactNode;
};

function CreateDialogShell(p: ShellProps) {
  return (
    <Dialog
      open={p.open}
      onOpenChange={(next) => {
        p.setOpen(next);
        if (!next) p.onReset();
      }}
    >
      <DialogTrigger render={<ConsoleButton variant="primary" />}>{p.trigger}</DialogTrigger>
      <DialogContent className={p.wide ? "sm:max-w-2xl" : "sm:max-w-lg"}>
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            p.onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">{p.title}</DialogTitle>
            <DialogDescription>{p.description}</DialogDescription>
          </DialogHeader>
          {p.children}
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={() => p.setOpen(false)}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={p.isSubmitting}>
              {p.isSubmitting ? "Creating…" : p.submitLabel}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const jsonArea = "h-64 resize-y rounded-lg border-control font-mono text-[13px] leading-5";

export function CreateUserDialog() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { form, handleSubmit, isSubmitting, errors } = useCreateUserForm((name) => {
    setOpen(false);
    toast.success(`Created user ${name}`);
    router.push(`/iam/users/${encodeURIComponent(name)}`);
  });
  return (
    <CreateDialogShell open={open} setOpen={setOpen} onReset={() => form.reset()} trigger="Create user" title="Create user" description="Then add permissions and create an access key to act as this user." submitLabel="Create user" isSubmitting={isSubmitting} onSubmit={handleSubmit}>
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="user-name">User name</FieldLabel>
        <Input id="user-name" autoComplete="off" spellCheck={false} placeholder="ci-deployer" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
        <FieldDescription>Up to 64 characters: letters, digits and + = , . @ _ -</FieldDescription>
        <FieldError errors={[errors.name]} />
      </Field>
      <Field data-invalid={Boolean(errors.path)}>
        <FieldLabel htmlFor="user-path">
          Path <span className="font-normal text-counter">- optional</span>
        </FieldLabel>
        <Input id="user-path" autoComplete="off" spellCheck={false} {...form.register("path")} />
        <FieldDescription>Groups users in the ARN, for example /ci/ gives arn:aws:iam::000000000000:user/ci/name.</FieldDescription>
        <FieldError errors={[errors.path]} />
      </Field>
    </CreateDialogShell>
  );
}

export function CreateRoleDialog() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { form, handleSubmit, isSubmitting, errors } = useCreateRoleForm((name) => {
    setOpen(false);
    toast.success(`Created role ${name}`);
    router.push(`/iam/roles/${encodeURIComponent(name)}`);
  });
  return (
    <CreateDialogShell open={open} setOpen={setOpen} onReset={() => form.reset()} trigger="Create role" title="Create role" description="The trust policy says who can assume the role." submitLabel="Create role" isSubmitting={isSubmitting} onSubmit={handleSubmit} wide>
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="role-name">Role name</FieldLabel>
        <Input id="role-name" autoComplete="off" spellCheck={false} placeholder="orders-api-lambda" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
        <FieldError errors={[errors.name]} />
      </Field>
      <Field>
        <FieldLabel htmlFor="role-description">
          Description <span className="font-normal text-counter">- optional</span>
        </FieldLabel>
        <Input id="role-description" autoComplete="off" {...form.register("description")} />
      </Field>
      <Field data-invalid={Boolean(errors.trustPolicy)}>
        <FieldLabel htmlFor="role-trust">Trust policy</FieldLabel>
        <Textarea id="role-trust" spellCheck={false} className={jsonArea} aria-invalid={Boolean(errors.trustPolicy)} {...form.register("trustPolicy")} />
        <FieldError errors={[errors.trustPolicy]} />
      </Field>
    </CreateDialogShell>
  );
}

export function CreatePolicyDialog() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { form, handleSubmit, isSubmitting, errors } = useCreatePolicyForm((arn) => {
    setOpen(false);
    toast.success("Policy created");
    router.push(policyHref(arn));
  });
  return (
    <CreateDialogShell open={open} setOpen={setOpen} onReset={() => form.reset()} trigger="Create policy" title="Create policy" description="A customer managed policy you can attach to users and roles." submitLabel="Create policy" isSubmitting={isSubmitting} onSubmit={handleSubmit} wide>
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="policy-name">Policy name</FieldLabel>
        <Input id="policy-name" autoComplete="off" spellCheck={false} placeholder="app-s3-read" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
        <FieldError errors={[errors.name]} />
      </Field>
      <Field>
        <FieldLabel htmlFor="policy-description">
          Description <span className="font-normal text-counter">- optional</span>
        </FieldLabel>
        <Input id="policy-description" autoComplete="off" {...form.register("description")} />
      </Field>
      <Field data-invalid={Boolean(errors.document)}>
        <FieldLabel htmlFor="policy-document">Policy document (JSON)</FieldLabel>
        <Textarea id="policy-document" spellCheck={false} className={jsonArea} aria-invalid={Boolean(errors.document)} {...form.register("document")} />
        <FieldError errors={[errors.document]} />
      </Field>
    </CreateDialogShell>
  );
}
