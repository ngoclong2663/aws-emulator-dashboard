"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { TextFilter } from "@/components/console/TextFilter";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import {
  useAllowTrigger,
  useDeleteClient,
  useDeleteDomain,
  useDeleteGroup,
  useDeletePool,
  useDeleteResourceServer,
  useDeleteUser,
  usePool,
  usePutPool,
  useUserAction,
  useUsers,
} from "../hooks/use-cognito";
import { FLOW_LABELS, functionHref, poolBodyOf, policyText, POOLS_HREF, secondsText, STATUS_LABELS } from "../lib/cognito";
import type { TPoolClient, TPoolGroup, TPoolUser, TResourceServer, TTrigger, TUserPool } from "../types";
import { CognitoNotice, linkClass, mono, none, RoleLink, ROOT, stamp } from "./parts";
import { ClientDialog, DomainDialog, GroupDialog, PasswordDialog, PoolDialog, ResourceServerDialog, TriggerDialog, UserDialog, UserGroupsDialog } from "./PoolDialogs";
import { SignInPanel } from "./SignInPanel";

type TDelete = { what: string; name: string; description: string; run: () => Promise<unknown>; after?: () => void } | null;

function useDeleting() {
  const [target, setTarget] = useState<TDelete>(null);
  const [pending, setPending] = useState(false);
  const dialog = (
    <ConfirmDeleteDialog
      open={target !== null}
      title={target ? `Delete ${target.what} ${target.name}?` : ""}
      description={target?.description ?? ""}
      confirmText={target?.name ?? ""}
      pending={pending}
      onOpenChange={(open) => !open && setTarget(null)}
      onConfirm={async () => {
        if (!target) return;
        setPending(true);
        try {
          await target.run();
          toast.success(`${target.what[0].toUpperCase()}${target.what.slice(1)} ${target.name} deleted`);
          setTarget(null);
          target.after?.();
        } catch (e) {
          toast.error(errorMessage(e, `Cognito refused to delete the ${target.what}`));
        } finally {
          setPending(false);
        }
      }}
    />
  );
  return { ask: setTarget, dialog };
}

type TDialog =
  | { kind: "edit" | "user" | "trigger" | "domain" }
  | { kind: "client"; item: TPoolClient | null }
  | { kind: "group"; item: TPoolGroup | null }
  | { kind: "server"; item: TResourceServer | null }
  | { kind: "password" | "groups"; user: TPoolUser }
  | null;

const userStatusType = (u: TPoolUser) => (!u.enabled ? "stopped" : u.status === "CONFIRMED" ? "success" : u.status === "UNCONFIRMED" || u.status === "FORCE_CHANGE_PASSWORD" ? "warning" : "info");

function UsersPanel({ pool, onDialog, onDelete }: { pool: TUserPool; onDialog: (d: TDialog) => void; onDelete: (u: TPoolUser) => void }) {
  const [filter, setFilter] = useState("");
  const query = useUsers(pool.id, filter.trim());
  const action = useUserAction();
  const users = query.data?.users ?? [];
  const act = (u: TPoolUser, kind: "confirm" | "enable" | "disable", done: string) =>
    action.mutate({ action: kind, poolId: pool.id, username: u.username }, { onSuccess: () => toast.success(done), onError: (e) => toast.error(errorMessage(e, "Cognito refused")) });
  const remove = (u: TPoolUser, group: string) =>
    action.mutate(
      { action: "remove-from-group", poolId: pool.id, username: u.username, group },
      { onSuccess: () => toast.success(`${u.email ?? u.username} removed from ${group}`), onError: (e) => toast.error(errorMessage(e, "Cognito refused")) },
    );
  return (
    <ConsoleContainer
      title="Users"
      counter={query.data ? `(${users.length})` : undefined}
      description="Up to 60, newest Cognito knows of. Confirm a user here: the emulator delivers no confirmation codes."
      actions={<ConsoleButton onClick={() => onDialog({ kind: "user" })}>Create user</ConsoleButton>}
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find users by the start of their username or email" countText={pluralize(users.length, "match", "matches")} />
        {query.isError ? <ConsoleAlert type="error" title="Couldn't list the users">{query.error.message}</ConsoleAlert> : null}
        <SimpleTable<TPoolUser>
          rows={users}
          keyOf={(u) => u.username}
          empty={query.isPending ? "Loading the users…" : filter ? "No user starts with that." : "No users yet."}
          columns={[
            {
              header: "User",
              cell: (u) => (
                <span className="flex flex-col">
                  <span className="font-bold break-all">{u.email ?? u.username}</span>
                  {u.email && u.email !== u.username ? <span className="font-mono text-xs break-all text-counter">{u.username}</span> : null}
                </span>
              ),
            },
            { header: "Status", cell: (u) => <StatusIndicator type={userStatusType(u)}>{u.enabled ? (STATUS_LABELS[u.status] ?? u.status) : "Disabled"}</StatusIndicator> },
            { header: "Email verified", cell: (u) => (u.email ? (u.emailVerified ? "Yes" : "No") : none) },
            {
              header: "Groups",
              cell: (u) =>
                u.groups.length ? (
                  <span className="flex flex-col gap-0.5">
                    {u.groups.map((g) => (
                      <span key={g} className="flex gap-2">
                        {g}
                        <RowAction label={`Remove ${u.email ?? u.username} from ${g}`} onClick={() => remove(u, g)}>
                          Remove
                        </RowAction>
                      </span>
                    ))}
                  </span>
                ) : (
                  none
                ),
            },
            { header: "Created", cell: (u) => stamp(u.created) },
            {
              header: "Actions",
              cell: (u) => {
                const who = u.email ?? u.username;
                return (
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {u.status === "UNCONFIRMED" ? (
                      <RowAction label={`Confirm ${who}`} onClick={() => act(u, "confirm", `${who} confirmed`)}>
                        Confirm
                      </RowAction>
                    ) : null}
                    {u.enabled ? (
                      <RowAction label={`Disable ${who}`} onClick={() => act(u, "disable", `${who} disabled`)}>
                        Disable
                      </RowAction>
                    ) : (
                      <RowAction label={`Enable ${who}`} onClick={() => act(u, "enable", `${who} enabled`)}>
                        Enable
                      </RowAction>
                    )}
                    <RowAction label={`Set password of ${who}`} onClick={() => onDialog({ kind: "password", user: u })}>
                      Set password
                    </RowAction>
                    <RowAction label={`Add ${who} to a group`} onClick={() => onDialog({ kind: "groups", user: u })}>
                      Add to group
                    </RowAction>
                    <RowAction label={`Delete ${who}`} onClick={() => onDelete(u)}>
                      Delete
                    </RowAction>
                  </span>
                );
              },
            },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

function ClientsPanel({ pool, onEdit, onDelete }: { pool: TUserPool; onEdit: (c: TPoolClient | null) => void; onDelete: (c: TPoolClient) => void }) {
  return (
    <ConsoleContainer title="App clients" counter={`(${pool.clients.length})`} description="How an app signs in. The secret, when there is one, stays on the console's server." actions={<ConsoleButton onClick={() => onEdit(null)}>Create app client</ConsoleButton>}>
      <SimpleTable<TPoolClient>
        rows={pool.clients}
        keyOf={(c) => c.id}
        empty="No app clients: nothing can sign in yet."
        columns={[
          {
            header: "Name",
            cell: (c) => (
              <span className="flex flex-col">
                <span className="font-bold break-all">{c.name}</span>
                <CopyText value={c.id} label={`client ID of ${c.name}`} />
              </span>
            ),
          },
          { header: "Secret", cell: (c) => (c.hasSecret ? "Yes" : "No") },
          {
            header: "Flows",
            cell: (c) => (
              <span className="flex flex-col text-sm">
                {c.flows.length ? c.flows.map((f) => <span key={f}>{FLOW_LABELS[f] ?? f}</span>) : <span className="text-counter">None</span>}
                {c.oauthFlows.length ? <span>OAuth: {c.oauthFlows.join(", ")}</span> : null}
              </span>
            ),
          },
          { header: "Scopes", cell: (c) => (c.scopes.length ? <span className="text-sm break-all">{c.scopes.join(", ")}</span> : none) },
          { header: "Tokens last", cell: (c) => <span className="text-sm">Access {secondsText(c.accessSeconds)}, ID {secondsText(c.idSeconds)}, refresh {secondsText(c.refreshSeconds)}</span> },
          {
            header: "Actions",
            cell: (c) => (
              <span className="flex gap-3">
                <RowAction label={`Edit app client ${c.name}`} onClick={() => onEdit(c)}>
                  Edit
                </RowAction>
                <RowAction label={`Delete app client ${c.name}`} onClick={() => onDelete(c)}>
                  Delete
                </RowAction>
              </span>
            ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}

function GroupsPanel({ pool, onEdit, onDelete }: { pool: TUserPool; onEdit: (g: TPoolGroup | null) => void; onDelete: (g: TPoolGroup) => void }) {
  return (
    <ConsoleContainer title="Groups" counter={`(${pool.groups.length})`} description="Tokens list a user's groups in cognito:groups." actions={<ConsoleButton onClick={() => onEdit(null)}>Create group</ConsoleButton>}>
      <SimpleTable<TPoolGroup>
        rows={pool.groups}
        keyOf={(g) => g.name}
        empty="No groups."
        columns={[
          { header: "Name", cell: (g) => <span className="font-bold break-all">{g.name}</span> },
          { header: "Description", cell: (g) => g.description || none },
          { header: "Precedence", cell: (g) => (g.precedence === null ? none : <span className="num">{g.precedence}</span>), numeric: true },
          { header: "Role", cell: (g) => (g.roleArn ? <RoleLink name={g.roleArn.split("/").pop() ?? g.roleArn} /> : none) },
          {
            header: "Actions",
            cell: (g) => (
              <span className="flex gap-3">
                <RowAction label={`Edit group ${g.name}`} onClick={() => onEdit(g)}>
                  Edit
                </RowAction>
                <RowAction label={`Delete group ${g.name}`} onClick={() => onDelete(g)}>
                  Delete
                </RowAction>
              </span>
            ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}

function TriggersPanel({ pool, onAdd }: { pool: TUserPool; onAdd: () => void }) {
  const allow = useAllowTrigger();
  const put = usePutPool();
  const blocked = pool.triggers.filter((t) => !t.allowed).length;
  return (
    <ConsoleContainer
      title="Lambda triggers"
      counter={`(${pool.triggers.length})`}
      description="Functions Cognito calls during sign-up and sign-in. Each needs a permission in the function's policy for cognito-idp.amazonaws.com, or the sign-up or sign-in fails."
      actions={<ConsoleButton onClick={onAdd}>Add trigger</ConsoleButton>}
    >
      <div className="flex flex-col gap-3">
        {blocked ? (
          <ConsoleAlert type="warning" title={`Cognito may not call ${blocked === 1 ? "one trigger" : `${blocked} triggers`}`}>
            Sign-ups or sign-ins that reach {blocked === 1 ? "it" : "them"} fail with AccessDeniedException. Use Allow Cognito to call it.
          </ConsoleAlert>
        ) : null}
        <SimpleTable<TTrigger>
          rows={pool.triggers}
          keyOf={(t) => t.name}
          empty="No triggers."
          columns={[
            { header: "Trigger", cell: (t) => <span className="font-bold">{t.label}</span> },
            {
              header: "Function",
              cell: (t) =>
                t.exists ? (
                  <Link href={functionHref(t.functionName)} className={`${linkClass} break-all`}>
                    {t.functionName}
                  </Link>
                ) : (
                  <span className="break-all">{t.functionName} (doesn&apos;t exist)</span>
                ),
            },
            { header: "Cognito may call it", cell: (t) => <StatusIndicator type={t.allowed ? "success" : "error"}>{t.allowed ? "Allowed" : "Not allowed"}</StatusIndicator> },
            {
              header: "Actions",
              cell: (t) => (
                <span className="flex flex-wrap gap-x-3">
                  {!t.allowed && t.exists ? (
                    <RowAction
                      label={`Allow Cognito to call ${t.functionName}`}
                      onClick={() =>
                        allow.mutate({ poolId: pool.id, functionName: t.functionName }, { onSuccess: () => toast.success(`Cognito may call ${t.functionName}`), onError: (e) => toast.error(errorMessage(e, "Lambda refused the permission")) })
                      }
                    >
                      Allow Cognito to call it
                    </RowAction>
                  ) : null}
                  <RowAction
                    label={`Remove ${t.label} trigger`}
                    onClick={() => {
                      const body = poolBodyOf(pool);
                      put.mutate({ ...body, triggers: body.triggers.filter((x) => x.name !== t.name) }, { onSuccess: () => toast.success(`${t.label} trigger removed`), onError: (e) => toast.error(errorMessage(e, "Cognito refused")) });
                    }}
                  >
                    Remove
                  </RowAction>
                </span>
              ),
            },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

function OAuthPanel({ pool, onDomain, onServer, onDeleteDomain, onDeleteServer }: { pool: TUserPool; onDomain: () => void; onServer: (s: TResourceServer | null) => void; onDeleteDomain: () => void; onDeleteServer: (s: TResourceServer) => void }) {
  return (
    <ConsoleContainer
      title="Domain and resource servers"
      description="For machine-to-machine tokens (client credentials). The emulator serves the token endpoint only: no hosted sign-in page."
      actions={
        <>
          {pool.domain ? <ConsoleButton onClick={onDeleteDomain}>Delete domain</ConsoleButton> : <ConsoleButton onClick={onDomain}>Add domain</ConsoleButton>}
          <ConsoleButton onClick={() => onServer(null)}>Create resource server</ConsoleButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <KeyValueGrid
          items={[
            { label: "Domain", value: pool.domain ? mono(pool.domain.domain) : "None" },
            { label: "Token endpoint on the emulator", value: pool.domain ? <CopyText value={pool.domain.tokenUrl} label="token endpoint" /> : none },
          ]}
        />
        <SimpleTable<TResourceServer>
          rows={pool.resourceServers}
          keyOf={(s) => s.identifier}
          empty="No resource servers."
          columns={[
            { header: "Identifier", cell: (s) => mono(s.identifier) },
            { header: "Name", cell: (s) => s.name },
            { header: "Scopes", cell: (s) => <span className="text-sm break-all">{s.scopes.map((x) => `${s.identifier}/${x.name}`).join(", ") || "None"}</span> },
            {
              header: "Actions",
              cell: (s) => (
                <span className="flex gap-3">
                  <RowAction label={`Edit resource server ${s.name}`} onClick={() => onServer(s)}>
                    Edit
                  </RowAction>
                  <RowAction label={`Delete resource server ${s.name}`} onClick={() => onDeleteServer(s)}>
                    Delete
                  </RowAction>
                </span>
              ),
            },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

function DetailsPanel({ pool }: { pool: TUserPool }) {
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "Pool ID", value: <CopyText value={pool.id} label="pool ID" /> },
          { label: "ARN", value: mono(pool.arn) },
          { label: "Issuer (iss) on the emulator", value: <CopyText value={pool.issuer} label="issuer" /> },
          { label: "Issuer on AWS", value: mono(pool.awsIssuer) },
          { label: "Signing keys (JWKS)", value: <CopyText value={pool.jwksUrl} label="JWKS URL" /> },
          { label: "Users sign in with", value: pool.usernameAttributes.length ? pool.usernameAttributes.join(", ").replace("phone_number", "phone number") : "A username" },
          { label: "Password policy", value: `${policyText(pool.passwordPolicy)}; temporary passwords last ${pool.passwordPolicy.temporaryDays} days` },
          { label: "Sign-up", value: pool.adminCreateOnly ? "Administrators only" : "Anyone with an app client (SignUp)" },
          { label: "Custom attributes", value: pool.customAttributes.length ? pool.customAttributes.map((a) => a.name).join(", ") : none },
          { label: "MFA", value: pool.mfa === "OFF" ? "Off" : pool.mfa },
          { label: "Deletion protection", value: pool.deletionProtection ? "On" : "Off" },
          { label: "Created", value: stamp(pool.created) },
        ]}
      />
    </ConsoleContainer>
  );
}

export function PoolScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = usePool(id);
  const removePool = useDeletePool();
  const removeClient = useDeleteClient();
  const removeGroup = useDeleteGroup();
  const removeUser = useDeleteUser();
  const removeDomain = useDeleteDomain();
  const removeServer = useDeleteResourceServer();
  const deleting = useDeleting();
  const [dialog, setDialog] = useState<TDialog>(null);
  const pool = query.data;
  const close = () => setDialog(null);
  return (
    <DetailPage
      root={ROOT}
      section="User pools"
      sectionHref={POOLS_HREF}
      name={pool?.name ?? (id || "User pool")}
      noun="user pool"
      missingCode="POOL_NOT_FOUND"
      notice={<CognitoNotice />}
      query={query}
      actions={
        pool ? (
          <>
            <ConsoleButton
              onClick={() =>
                deleting.ask({
                  what: "user pool",
                  name: pool.name,
                  description: pool.domain ? "Cognito refuses while the pool has a domain: delete the domain first." : "Its users, clients and groups go with it; tokens it issued stop verifying.",
                  run: () => removePool.mutateAsync(pool.id),
                  after: () => router.push(POOLS_HREF),
                })
              }
            >
              Delete
            </ConsoleButton>
            <ConsoleButton onClick={() => setDialog({ kind: "edit" })}>Edit</ConsoleButton>
          </>
        ) : null
      }
    >
      {pool ? (
        <>
          <SignInPanel pool={pool} />
          <UsersPanel
            pool={pool}
            onDialog={setDialog}
            onDelete={(u) => deleting.ask({ what: "user", name: u.email ?? u.username, description: "They can't sign in any more; tokens already issued stay valid until they expire.", run: () => removeUser.mutateAsync({ poolId: pool.id, username: u.username }) })}
          />
          <ClientsPanel
            pool={pool}
            onEdit={(item) => setDialog({ kind: "client", item })}
            onDelete={(c) => deleting.ask({ what: "app client", name: c.name, description: "Apps using its ID can't sign in any more.", run: () => removeClient.mutateAsync({ poolId: pool.id, id: c.id }) })}
          />
          <GroupsPanel
            pool={pool}
            onEdit={(item) => setDialog({ kind: "group", item })}
            onDelete={(g) => deleting.ask({ what: "group", name: g.name, description: "Its users stay; new tokens no longer list it.", run: () => removeGroup.mutateAsync({ poolId: pool.id, name: g.name }) })}
          />
          <TriggersPanel pool={pool} onAdd={() => setDialog({ kind: "trigger" })} />
          <OAuthPanel
            pool={pool}
            onDomain={() => setDialog({ kind: "domain" })}
            onServer={(item) => setDialog({ kind: "server", item })}
            onDeleteDomain={() => pool.domain && deleting.ask({ what: "domain", name: pool.domain.domain, description: "Its token endpoint stops answering.", run: () => removeDomain.mutateAsync({ poolId: pool.id, domain: pool.domain?.domain ?? "" }) })}
            onDeleteServer={(s) => deleting.ask({ what: "resource server", name: s.name, description: "Its scopes can no longer be granted.", run: () => removeServer.mutateAsync({ poolId: pool.id, identifier: s.identifier }) })}
          />
          <DetailsPanel pool={pool} />
          <PairsPanel title="Tags" pairs={pool.tags} empty="No tags." />
          {dialog?.kind === "edit" ? <PoolDialog pool={pool} onClose={close} onSaved={() => undefined} /> : null}
          {dialog?.kind === "user" ? <UserDialog pool={pool} onClose={close} /> : null}
          {dialog?.kind === "password" ? <PasswordDialog pool={pool} user={dialog.user} onClose={close} /> : null}
          {dialog?.kind === "groups" ? <UserGroupsDialog pool={pool} user={dialog.user} onClose={close} /> : null}
          {dialog?.kind === "client" ? <ClientDialog pool={pool} client={dialog.item} onClose={close} /> : null}
          {dialog?.kind === "group" ? <GroupDialog pool={pool} group={dialog.item} onClose={close} /> : null}
          {dialog?.kind === "trigger" ? <TriggerDialog pool={pool} onClose={close} /> : null}
          {dialog?.kind === "domain" ? <DomainDialog pool={pool} onClose={close} /> : null}
          {dialog?.kind === "server" ? <ResourceServerDialog pool={pool} server={dialog.item} onClose={close} /> : null}
          {deleting.dialog}
        </>
      ) : null}
    </DetailPage>
  );
}
