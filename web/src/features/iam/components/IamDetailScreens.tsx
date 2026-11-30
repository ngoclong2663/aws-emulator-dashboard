"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { ApiClientError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

import { useDeletePolicy, useDeleteRole, useDeleteUser } from "../hooks/use-iam-mutations";
import { usePolicy, useRole, useUser } from "../hooks/use-iam-queries";
import { AccessCheckPanel } from "./AccessCheckPanel";
import { AccessKeysPanel } from "./AccessKeysPanel";
import { DetailFrame } from "./DetailFrame";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { IamEvaluationNotice } from "./IamEvaluationNotice";
import { JsonBlock } from "./JsonBlock";
import { PermissionsPanel } from "./PermissionsPanel";
import { VersionsPanel } from "./VersionsPanel";

const fail = (err: unknown, fallback: string) => toast.error(err instanceof ApiClientError ? err.message : fallback);

export function UserScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useUser(name);
  const del = useDeleteUser();
  const [deleting, setDeleting] = useState(false);
  const u = query.data;

  return (
    <DetailFrame
      crumbs={[{ label: "IAM", href: "/iam/users" }, { label: "Users", href: "/iam/users" }, { label: name }]}
      title={name}
      query={query}
      backHref="/iam/users"
      backLabel="Go to users"
      deleteButton={u && !u.isEmulatorUser ? <ConsoleButton onClick={() => setDeleting(true)}>Delete</ConsoleButton> : undefined}
    >
      {u ? (
        <>
          {u.isEmulatorUser ? (
            <ConsoleAlert type="info" title="This is the console's own identity">
              The emulator writes its keys to ~/.aws/emulator/&lt;port&gt;/ and gives it full access without policies. To test permissions, create another user.
            </ConsoleAlert>
          ) : (
            <IamEvaluationNotice />
          )}
          <ConsoleContainer title="Summary">
            <KeyValueGrid
              items={[
                { label: "ARN", value: <CopyText value={u.arn} label="user ARN" /> },
                { label: "Path", value: <span className="font-mono text-[13px]">{u.path}</span> },
                { label: "Created", value: u.isEmulatorUser ? "-" : (formatDateTime(u.createdAt) ?? "-") },
                {
                  label: "Groups",
                  value: u.groups.length ? (
                    <span className="flex flex-wrap gap-x-3">
                      {u.groups.map((g) => (
                        <Link key={g} href={`/iam/groups/${encodeURIComponent(g)}`} className="font-bold text-link hover:text-link-hover hover:underline">
                          {g}
                        </Link>
                      ))}
                    </span>
                  ) : (
                    "-"
                  ),
                },
              ]}
            />
          </ConsoleContainer>
          <PermissionsPanel kind="users" name={name} attached={u.attached} inline={u.inline} readOnly={u.isEmulatorUser} />
          {u.isEmulatorUser ? null : <AccessCheckPanel arn={u.arn} />}
          {/* A new key's secret is shown once: it must not come back with the page. */}
          <ResetOnLeave>
            <AccessKeysPanel user={name} keys={u.accessKeys} readOnly={u.isEmulatorUser} />
          </ResetOnLeave>
        </>
      ) : null}
      <ConfirmDeleteDialog
        open={deleting}
        title="Delete user"
        description={<>Deletes {name} after removing its groups, policies and access keys. There is no undo.</>}
        confirmText={name}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(name);
            toast.success(`Deleted user ${name}`);
            router.push("/iam/users");
          } catch (err) {
            fail(err, "The user could not be deleted");
          }
        }}
      />
    </DetailFrame>
  );
}

export function RoleScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useRole(name);
  const del = useDeleteRole();
  const [deleting, setDeleting] = useState(false);
  const r = query.data;

  return (
    <DetailFrame
      crumbs={[{ label: "IAM", href: "/iam/users" }, { label: "Roles", href: "/iam/roles" }, { label: name }]}
      title={name}
      query={query}
      backHref="/iam/roles"
      backLabel="Go to roles"
      deleteButton={r && !r.serviceLinked ? <ConsoleButton onClick={() => setDeleting(true)}>Delete</ConsoleButton> : undefined}
    >
      {r ? (
        <>
          {r.serviceLinked ? (
            <ConsoleAlert type="info" title="Service-linked role">
              Created and managed by an AWS service. It can&apos;t be edited or deleted here.
            </ConsoleAlert>
          ) : null}
          <ConsoleContainer title="Summary">
            <KeyValueGrid
              items={[
                { label: "ARN", value: <CopyText value={r.arn} label="role ARN" /> },
                { label: "Description", value: r.description ?? "-" },
                { label: "Created", value: formatDateTime(r.createdAt) ?? "-" },
                { label: "Path", value: <span className="font-mono text-[13px]">{r.path}</span> },
                { label: "Maximum session duration", value: r.maxSessionDuration ? `${r.maxSessionDuration / 3600} hour${r.maxSessionDuration === 3600 ? "" : "s"}` : "-" },
                { label: "Trusted entities", value: r.trustedEntities.join(", ") || "-" },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Trust policy" description="Who can assume this role.">
            <JsonBlock text={r.trustPolicy} label="Trust policy" />
          </ConsoleContainer>
          <PermissionsPanel kind="roles" name={name} attached={r.attached} inline={r.inline} readOnly={r.serviceLinked} />
          <AccessCheckPanel arn={r.arn} />
        </>
      ) : null}
      <ConfirmDeleteDialog
        open={deleting}
        title="Delete role"
        description={<>Deletes {name} after detaching its policies. There is no undo.</>}
        confirmText={name}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(name);
            toast.success(`Deleted role ${name}`);
            router.push("/iam/roles");
          } catch (err) {
            fail(err, "The role could not be deleted");
          }
        }}
      />
    </DetailFrame>
  );
}

export function PolicyScreen({ arn }: { arn: string }) {
  const router = useRouter();
  const query = usePolicy(arn);
  const del = useDeletePolicy();
  const [deleting, setDeleting] = useState(false);
  const p = query.data;
  const name = arn.split("/").pop() ?? arn;
  const entityLink = (href: string, label: string) => (
    <Link key={href} href={href} className="font-bold text-link hover:text-link-hover hover:underline">
      {label}
    </Link>
  );

  return (
    <DetailFrame
      crumbs={[{ label: "IAM", href: "/iam/users" }, { label: "Policies", href: "/iam/policies" }, { label: name }]}
      title={name}
      query={query}
      backHref="/iam/policies"
      backLabel="Go to policies"
      deleteButton={p && !p.awsManaged ? <ConsoleButton onClick={() => setDeleting(true)}>Delete</ConsoleButton> : undefined}
    >
      {p ? (
        <>
          <ConsoleContainer title="Policy details">
            <KeyValueGrid
              items={[
                { label: "Type", value: p.awsManaged ? "AWS managed" : "Customer managed" },
                { label: "ARN", value: <CopyText value={p.arn} label="policy ARN" /> },
                { label: "Default version", value: p.defaultVersionId ?? "-" },
                { label: "Description", value: p.description ?? "-" },
                { label: "Created", value: formatDateTime(p.createdAt) ?? "-" },
                { label: "Updated", value: formatDateTime(p.updatedAt) ?? "-" },
              ]}
            />
          </ConsoleContainer>
          <VersionsPanel arn={arn} readOnly={p.awsManaged} />
          <ConsoleContainer title="Entities attached" counter={`(${p.attachedUsers.length + p.attachedRoles.length + p.attachedGroups.length})`}>
            {p.attachedUsers.length + p.attachedRoles.length + p.attachedGroups.length === 0 ? (
              <p className="py-4 text-center text-muted-foreground">Not attached to any user, role or group.</p>
            ) : (
              <KeyValueGrid
                items={[
                  { label: "Users", value: p.attachedUsers.length ? <span className="flex flex-wrap gap-x-3">{p.attachedUsers.map((u) => entityLink(`/iam/users/${encodeURIComponent(u)}`, u))}</span> : "-" },
                  { label: "Roles", value: p.attachedRoles.length ? <span className="flex flex-wrap gap-x-3">{p.attachedRoles.map((r) => entityLink(`/iam/roles/${encodeURIComponent(r)}`, r))}</span> : "-" },
                  { label: "Groups", value: p.attachedGroups.length ? <span className="flex flex-wrap gap-x-3">{p.attachedGroups.map((g) => entityLink(`/iam/groups/${encodeURIComponent(g)}`, g))}</span> : "-" },
                ]}
              />
            )}
          </ConsoleContainer>
        </>
      ) : null}
      <ConfirmDeleteDialog
        open={deleting}
        title="Delete policy"
        description={<>Detaches {name} from every user, role and group, then deletes it. There is no undo.</>}
        confirmText={name}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(arn);
            toast.success(`Deleted policy ${name}`);
            router.push("/iam/policies");
          } catch (err) {
            fail(err, "The policy could not be deleted");
          }
        }}
      />
    </DetailFrame>
  );
}
