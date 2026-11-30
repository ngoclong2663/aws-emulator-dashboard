"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { CopyText } from "@/components/console/CopyText";
import { FormDialog } from "@/components/console/FormDialog";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { RefreshButton } from "@/components/console/RefreshButton";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { addMemberApi, createGroupApi, deleteGroupApi, removeMemberApi } from "../api/iam-api";
import { useIamMutation } from "../hooks/use-iam-mutations";
import { useGroup, useGroups, useUsers } from "../hooks/use-iam-queries";
import { createGroupSchema, type TCreateGroupValues } from "../schemas/iam-schemas";
import { AccessCheckPanel } from "./AccessCheckPanel";
import { DetailFrame } from "./DetailFrame";
import { IamEvaluationNotice } from "./IamEvaluationNotice";
import { PermissionsPanel } from "./PermissionsPanel";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";
const groupHref = (name: string) => `/iam/groups/${encodeURIComponent(name)}`;

function CreateGroupDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const create = useIamMutation(createGroupApi);
  const form = useForm<TCreateGroupValues, unknown, z.output<typeof createGroupSchema>>({
    resolver: zodResolver(createGroupSchema),
    defaultValues: { name: "", path: "/" },
  });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      await create.mutateAsync(values);
      toast.success(`Created group ${values.name}`);
      onClose();
      router.push(groupHref(values.name));
    } catch (err) {
      form.setError(errorField(err) === "path" ? "path" : "name", { message: errorMessage(err, "The group could not be created") });
    }
  });
  return (
    <FormDialog title="Create group" description="Policies on a group apply to all its members." submitLabel="Create group" pending={isSubmitting} onSubmit={submit} onClose={onClose}>
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="group-name">Group name</FieldLabel>
        <Input id="group-name" autoComplete="off" spellCheck={false} {...form.register("name")} />
        <FieldError errors={[errors.name]} />
      </Field>
      <Field data-invalid={Boolean(errors.path)}>
        <FieldLabel htmlFor="group-path">Path</FieldLabel>
        <Input id="group-path" autoComplete="off" spellCheck={false} {...form.register("path")} />
        <FieldDescription>Part of the ARN, for example /dev/.</FieldDescription>
        <FieldError errors={[errors.path]} />
      </Field>
    </FormDialog>
  );
}

export function GroupsScreen() {
  const query = useGroups();
  const [creating, setCreating] = useState(false);
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "IAM", href: "/iam/users" }, { label: "User groups" }]} />
      <IamEvaluationNotice />
      <ConsoleContainer
        level={1}
        title="User groups"
        counter={query.data ? `(${query.data.groups.length})` : undefined}
        actions={
          <>
            <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
            <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
              Create group
            </ConsoleButton>
          </>
        }
      >
        {query.error instanceof ApiClientError && query.error.status === 503 ? (
          <EmulatorUnavailable message={query.error.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
        ) : query.isError ? (
          <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load groups: {query.error.message}</p>
        ) : query.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <SimpleTable
            rows={query.data.groups}
            keyOf={(g) => g.name}
            empty="No groups yet."
            columns={[
              {
                header: "Group name",
                cell: (g) => (
                  <Link href={groupHref(g.name)} className={linkClass}>
                    {g.name}
                  </Link>
                ),
              },
              { header: "Path", cell: (g) => <span className="font-mono text-[13px]">{g.path}</span> },
              { header: "Created", cell: (g) => <span className="num">{formatDateTime(g.createdAt) ?? "-"}</span> },
            ]}
          />
        )}
      </ConsoleContainer>
      {creating ? <CreateGroupDialog onClose={() => setCreating(false)} /> : null}
    </PageContent>
  );
}

function AddMemberDialog({ group, members, onClose }: { group: string; members: string[]; onClose: () => void }) {
  const users = useUsers();
  const candidates = (users.data?.users ?? []).filter((u) => !members.includes(u.name) && !u.isEmulatorUser);
  const [picked, setPicked] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useIamMutation((user: string) => addMemberApi(group, user));
  const value = picked || candidates[0]?.name || "";
  return (
    <FormDialog
      title="Add user"
      description={`To group ${group}.`}
      submitLabel="Add user"
      pending={add.isPending}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!value) return setError("There is no user to add");
        try {
          await add.mutateAsync(value);
          toast.success(`Added ${value} to ${group}`);
          onClose();
        } catch (err) {
          setError(errorMessage(err, "The user could not be added"));
        }
      }}
    >
      <Field>
        <FieldLabel>User</FieldLabel>
        {users.data && candidates.length === 0 ? (
          <FieldDescription>Every user is already a member.</FieldDescription>
        ) : (
          <ConsoleSelect label="User" value={value} options={candidates.map((u) => ({ value: u.name, label: u.name }))} onChange={setPicked} />
        )}
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </FormDialog>
  );
}

export function GroupScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useGroup(name);
  const del = useIamMutation(deleteGroupApi);
  const remove = useIamMutation((user: string) => removeMemberApi(name, user));
  const [dialog, setDialog] = useState<"add" | "delete" | null>(null);
  const g = query.data;
  return (
    <DetailFrame
      crumbs={[{ label: "IAM", href: "/iam/users" }, { label: "User groups", href: "/iam/groups" }, { label: name }]}
      title={name}
      query={query}
      backHref="/iam/groups"
      backLabel="Go to groups"
      deleteButton={g ? <ConsoleButton onClick={() => setDialog("delete")}>Delete</ConsoleButton> : undefined}
    >
      {g ? (
        <>
          <IamEvaluationNotice />
          <ConsoleContainer title="Summary">
            <KeyValueGrid
              items={[
                { label: "ARN", value: <CopyText value={g.arn} label="group ARN" /> },
                { label: "Path", value: <span className="font-mono text-[13px]">{g.path}</span> },
                { label: "Created", value: formatDateTime(g.createdAt) ?? "-" },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Members" counter={`(${g.members.length})`} actions={<ConsoleButton onClick={() => setDialog("add")}>Add user</ConsoleButton>}>
            <SimpleTable
              rows={g.members}
              keyOf={(m) => m}
              empty="No members."
              columns={[
                {
                  header: "User",
                  cell: (m) => (
                    <Link href={`/iam/users/${encodeURIComponent(m)}`} className={linkClass}>
                      {m}
                    </Link>
                  ),
                },
                {
                  header: "Actions",
                  cell: (m) => (
                    <span className="flex justify-end">
                      <RowAction
                        label={`Remove ${m}`}
                        disabled={remove.isPending}
                        onClick={async () => {
                          try {
                            await remove.mutateAsync(m);
                            toast.success(`Removed ${m} from ${name}`);
                          } catch (err) {
                            toast.error(errorMessage(err, "The user could not be removed"));
                          }
                        }}
                      >
                        Remove
                      </RowAction>
                    </span>
                  ),
                },
              ]}
            />
          </ConsoleContainer>
          <PermissionsPanel kind="groups" name={name} attached={g.attached} inline={g.inline} />
          <AccessCheckPanel arn={g.arn} />
        </>
      ) : null}
      {g && dialog === "add" ? <AddMemberDialog group={name} members={g.members} onClose={() => setDialog(null)} /> : null}
      <ConfirmDeleteDialog
        open={dialog === "delete"}
        title="Delete group"
        description={<>Deletes {name} after removing its members and policies. The users stay. There is no undo.</>}
        confirmText={name}
        pending={del.isPending}
        onOpenChange={(open) => !open && setDialog(null)}
        onConfirm={async () => {
          try {
            await del.mutateAsync(name);
            toast.success(`Deleted group ${name}`);
            router.push("/iam/groups");
          } catch (err) {
            toast.error(errorMessage(err, "The group could not be deleted"));
          }
        }}
      />
    </DetailFrame>
  );
}
