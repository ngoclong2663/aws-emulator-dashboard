"use client";

import { useState } from "react";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { listOf, Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { numberOf } from "@/features/apigateway/lib/form";
import { useRoles } from "@/features/iam/hooks/use-iam-queries";
import { useFunctions } from "@/features/lambda/hooks/use-lambda";

import { usePutClient, usePutDomain, usePutGroup, usePutPool, usePutResourceServer, usePutUser, useUserAction } from "../hooks/use-cognito";
import { FLOW_LABELS, poolBodyOf, TRIGGER_LABELS } from "../lib/cognito";
import { AUTH_FLOWS, clientSchema, domainSchema, groupSchema, OAUTH_FLOWS, resourceServerSchema, TRIGGER_NAMES, userActionSchema, userPoolSchema, userSchema } from "../schemas/cognito-schemas";
import type { TPoolClient, TPoolGroup, TPoolUser, TResourceServer, TUserPool } from "../types";
import { Toggle } from "./parts";

const err = (message: string | undefined) => (message ? [{ message }] : []);

function CheckGroup<T extends string>({ label, values, options, onChange, issue }: { label: string; values: T[]; options: { value: T; label: string }[]; onChange: (v: T[]) => void; issue?: string }) {
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex flex-col gap-2">
        {options.map((o) => (
          <Toggle key={o.value} label={o.label} checked={values.includes(o.value)} onChange={(on) => onChange(on ? [...values, o.value] : values.filter((v) => v !== o.value))} />
        ))}
      </div>
      <FieldError errors={err(issue)} />
    </Field>
  );
}

type TPoolDialogProps = { pool: TUserPool | null; onClose: () => void; onSaved: (id: string) => void };

/** Create a user pool, or change its name, password policy and sign-up. Triggers keep what they are. */
export function PoolDialog({ pool, onClose, onSaved }: TPoolDialogProps) {
  const f = useDialogSave(usePutPool(), "Cognito refused the user pool");
  const base = pool ? poolBodyOf(pool) : null;
  const [name, setName] = useState(pool?.name ?? "");
  const [signInWith, setSignInWith] = useState<"username" | "email">(pool ? (pool.usernameAttributes.includes("email") ? "email" : "username") : "email");
  const [minLength, setMinLength] = useState(String(pool?.passwordPolicy.minLength ?? 8));
  const [upper, setUpper] = useState(pool?.passwordPolicy.requireUppercase ?? true);
  const [lower, setLower] = useState(pool?.passwordPolicy.requireLowercase ?? true);
  const [numbers, setNumbers] = useState(pool?.passwordPolicy.requireNumbers ?? true);
  const [symbols, setSymbols] = useState(pool?.passwordPolicy.requireSymbols ?? false);
  const [temporaryDays, setTemporaryDays] = useState(String(pool?.passwordPolicy.temporaryDays ?? 7));
  const [adminOnly, setAdminOnly] = useState(pool?.adminCreateOnly ?? false);
  const [protect, setProtect] = useState(pool?.deletionProtection ?? false);
  return (
    <FormDialog
      title={pool ? `Edit ${pool.name}` : "Create user pool"}
      description={pool ? "Cognito resets every setting an update leaves out, so the console sends them all, triggers included." : "A directory of users who sign up and sign in. Add an app client on its page to sign in."}
      submitLabel={pool ? "Save" : "Create user pool"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(
          userPoolSchema,
          {
            id: pool?.id,
            name,
            usernameAttributes: base ? base.usernameAttributes : signInWith === "email" ? ["email"] : [],
            minLength: numberOf(minLength),
            requireUppercase: upper,
            requireLowercase: lower,
            requireNumbers: numbers,
            requireSymbols: symbols,
            temporaryDays: numberOf(temporaryDays),
            adminCreateOnly: adminOnly,
            deletionProtection: protect,
            triggers: base?.triggers ?? [],
          },
          { toast: () => (pool ? `User pool ${name} saved` : `User pool ${name} created`), then: (r) => (onSaved(r.id), onClose()) },
        );
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      <TextField id="pool-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      {pool ? null : (
        <Field>
          <FieldLabel>Users sign in with</FieldLabel>
          <RadioRow<"username" | "email">
            label="Users sign in with"
            value={signInWith}
            onChange={setSignInWith}
            options={[
              { value: "email", label: "Email address", hint: "The email is the username; Cognito gives each user a UUID too" },
              { value: "username", label: "Username", hint: "A name the user picks" },
            ]}
          />
          <FieldDescription>It can&apos;t change after the pool is created.</FieldDescription>
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="pool-min" label="Minimum password length" numeric value={minLength} onChange={setMinLength} issue={f.issues.minLength} />
        <TextField id="pool-temp" label="Temporary passwords last (days)" numeric value={temporaryDays} onChange={setTemporaryDays} issue={f.issues.temporaryDays} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Toggle label="A lowercase letter" checked={lower} onChange={setLower} />
        <Toggle label="An uppercase letter" checked={upper} onChange={setUpper} />
        <Toggle label="A number" checked={numbers} onChange={setNumbers} />
        <Toggle label="A symbol" checked={symbols} onChange={setSymbols} />
      </div>
      <Toggle label="Only administrators create users" hint="SignUp is refused; create users here or with AdminCreateUser." checked={adminOnly} onChange={setAdminOnly} />
      <Toggle label="Deletion protection" hint="DeleteUserPool is refused until this is off." checked={protect} onChange={setProtect} />
    </FormDialog>
  );
}

type TClientDialogProps = { pool: TUserPool; client: TPoolClient | null; onClose: () => void };

export function ClientDialog({ pool, client, onClose }: TClientDialogProps) {
  const f = useDialogSave(usePutClient(), "Cognito refused the app client");
  const [name, setName] = useState(client?.name ?? "");
  const [secret, setSecret] = useState(client?.hasSecret ?? false);
  const [flows, setFlows] = useState<(typeof AUTH_FLOWS)[number][]>(
    (client?.flows.filter((x): x is (typeof AUTH_FLOWS)[number] => (AUTH_FLOWS as readonly string[]).includes(x)) as (typeof AUTH_FLOWS)[number][] | undefined) ?? ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
  );
  const [oauth, setOauth] = useState<(typeof OAUTH_FLOWS)[number][]>((client?.oauthFlows as (typeof OAUTH_FLOWS)[number][] | undefined) ?? []);
  const [scopes, setScopes] = useState(client?.scopes.join(", ") ?? "");
  const [callbacks, setCallbacks] = useState(client?.callbackUrls.join("\n") ?? "");
  const [access, setAccess] = useState(String((client?.accessSeconds ?? 3600) / 60));
  const [idMin, setIdMin] = useState(String((client?.idSeconds ?? 3600) / 60));
  const [refresh, setRefresh] = useState(String(Math.max(1, Math.round((client?.refreshSeconds ?? 2_592_000) / 86_400))));
  const scopeHint = pool.resourceServers.flatMap((r) => r.scopes.map((s) => `${r.identifier}/${s.name}`));
  return (
    <FormDialog
      title={client ? `Edit ${client.name}` : "Create app client"}
      description="How an app signs in: the flows it may use, whether it has a secret, and how long its tokens last."
      submitLabel={client ? "Save" : "Create app client"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(
          clientSchema,
          {
            poolId: pool.id,
            id: client?.id,
            name,
            generateSecret: secret,
            flows,
            oauthFlows: oauth,
            scopes: listOf(scopes),
            callbackUrls: listOf(callbacks),
            accessMinutes: numberOf(access),
            idMinutes: numberOf(idMin),
            refreshDays: numberOf(refresh),
          },
          { toast: () => (client ? `App client ${name} saved` : `App client ${name} created`), then: onClose },
        );
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      <TextField id="client-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      {client ? null : <Toggle label="Generate a client secret" hint="For a server-side app. Each sign-in must then send SECRET_HASH; the console computes it." checked={secret} onChange={setSecret} />}
      <CheckGroup label="Sign-in flows" values={flows} onChange={setFlows} options={AUTH_FLOWS.map((v) => ({ value: v, label: FLOW_LABELS[v] }))} issue={f.issues.flows} />
      <CheckGroup
        label="OAuth flows"
        values={oauth}
        onChange={setOauth}
        options={OAUTH_FLOWS.map((v) => ({ value: v, label: v === "client_credentials" ? "Client credentials (machine to machine)" : v === "code" ? "Authorization code" : "Implicit" }))}
        issue={f.issues.oauthFlows}
      />
      {oauth.length ? (
        <>
          <TextField id="client-scopes" label="Scopes" value={scopes} onChange={setScopes} issue={f.issues.scopes} hint={scopeHint.length ? `Comma-separated. The pool's resource servers offer ${scopeHint.join(", ")}.` : "Comma-separated, like openid, email."} />
          {oauth.some((o) => o !== "client_credentials") ? (
            <Field data-invalid={Boolean(f.issues.callbackUrls)}>
              <FieldLabel htmlFor="client-callbacks">Callback URLs</FieldLabel>
              <Textarea id="client-callbacks" rows={2} className="font-mono text-[13px]" value={callbacks} onChange={(e) => setCallbacks(e.target.value)} />
              <FieldDescription>One a line. The emulator serves no hosted sign-in page, so these flows can&apos;t be tried here.</FieldDescription>
              <FieldError errors={err(f.issues.callbackUrls)} />
            </Field>
          ) : null}
        </>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField id="client-access" label="Access token (minutes)" numeric value={access} onChange={setAccess} issue={f.issues.accessMinutes} />
        <TextField id="client-id-token" label="ID token (minutes)" numeric value={idMin} onChange={setIdMin} issue={f.issues.idMinutes} />
        <TextField id="client-refresh" label="Refresh token (days)" numeric value={refresh} onChange={setRefresh} issue={f.issues.refreshDays} />
      </div>
    </FormDialog>
  );
}

export function UserDialog({ pool, onClose }: { pool: TUserPool; onClose: () => void }) {
  const f = useDialogSave(usePutUser(), "Cognito refused the user");
  const byEmail = pool.usernameAttributes.includes("email");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [verified, setVerified] = useState(true);
  const [password, setPassword] = useState("");
  const [permanent, setPermanent] = useState(true);
  return (
    <FormDialog
      title="Create user"
      description="AdminCreateUser: nothing is sent to the user, and the emulator delivers no messages anyway."
      submitLabel="Create user"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(userSchema, { poolId: pool.id, username, email: byEmail ? "" : email, emailVerified: verified, password, permanent }, { toast: () => `User ${username} created`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not created" />
      <TextField id="user-name" label={byEmail ? "Email address" : "Username"} value={username} onChange={setUsername} issue={f.issues.username} hint={byEmail ? "The pool signs in with email: it is the username." : undefined} />
      {byEmail ? null : <TextField id="user-email" label="Email (optional)" value={email} onChange={setEmail} issue={f.issues.email} />}
      <Toggle label="Mark the email as verified" checked={verified} onChange={setVerified} />
      <Field>
        <FieldLabel>Password</FieldLabel>
        <RadioRow<"permanent" | "temporary">
          label="Password"
          value={permanent ? "permanent" : "temporary"}
          onChange={(v) => setPermanent(v === "permanent")}
          options={[
            { value: "permanent", label: "Permanent", hint: "The user is confirmed and signs in with it" },
            { value: "temporary", label: "Temporary", hint: "The first sign-in asks for a new one (NEW_PASSWORD_REQUIRED)" },
          ]}
        />
      </Field>
      <TextField id="user-password" label="Password" value={password} onChange={setPassword} issue={f.issues.password} hint="It must meet the pool's password policy." />
    </FormDialog>
  );
}

export function PasswordDialog({ pool, user, onClose }: { pool: TUserPool; user: TPoolUser; onClose: () => void }) {
  const f = useDialogSave(useUserAction(), "Cognito refused the password");
  const [password, setPassword] = useState("");
  const [permanent, setPermanent] = useState(true);
  return (
    <FormDialog
      title={`Set a password for ${user.email ?? user.username}`}
      description="AdminSetUserPassword. A permanent password confirms the user; a temporary one makes the next sign-in ask for a new one."
      submitLabel="Set password"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(userActionSchema, { action: "set-password", poolId: pool.id, username: user.username, password, permanent }, { toast: () => "Password set", then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not set" />
      <TextField id="set-password" label="Password" value={password} onChange={setPassword} issue={f.issues.password} />
      <Toggle label="Permanent" checked={permanent} onChange={setPermanent} />
    </FormDialog>
  );
}

export function UserGroupsDialog({ pool, user, onClose }: { pool: TUserPool; user: TPoolUser; onClose: () => void }) {
  const f = useDialogSave(useUserAction(), "Cognito refused the change");
  const others = pool.groups.filter((g) => !user.groups.includes(g.name));
  const [group, setGroup] = useState(others[0]?.name ?? "");
  const who = user.email ?? user.username;
  return (
    <FormDialog
      title={`Groups of ${who}`}
      description="Tokens issued after a change list the groups in cognito:groups."
      submitLabel="Add to group"
      pending={f.pending}
      blocked={!others.length}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(userActionSchema, { action: "add-to-group", poolId: pool.id, username: user.username, group }, { toast: () => `${who} added to ${group}`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not changed" />
      <p className="text-sm">{user.groups.length ? `In ${user.groups.join(", ")}. Remove a group from the Users table.` : "In no group."}</p>
      {others.length ? <ConsoleSelect label="Group" value={group} onChange={setGroup} options={others.map((g) => ({ value: g.name, label: g.name }))} /> : <p className="text-sm">No other group: create one in the Groups panel.</p>}
    </FormDialog>
  );
}

export function GroupDialog({ pool, group, onClose }: { pool: TUserPool; group: TPoolGroup | null; onClose: () => void }) {
  const f = useDialogSave(usePutGroup(), "Cognito refused the group");
  const roles = useRoles(true);
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [precedence, setPrecedence] = useState(group?.precedence === null || group?.precedence === undefined ? "" : String(group.precedence));
  const [role, setRole] = useState(group?.roleArn ?? "");
  const roleOptions = [{ value: "", label: "No role" }, ...(roles.data?.roles ?? []).map((r) => ({ value: r.arn, label: r.name }))];
  return (
    <FormDialog
      title={group ? `Edit group ${group.name}` : "Create group"}
      description="Users in a group get it in cognito:groups. An identity pool can map a group's role to its users."
      submitLabel={group ? "Save" : "Create group"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(groupSchema, { poolId: pool.id, name, description, precedence: precedence.trim() ? numberOf(precedence) : null, roleArn: role || null }, { toast: () => (group ? `Group ${name} saved` : `Group ${name} created`), then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      {group ? null : <TextField id="group-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />}
      <TextField id="group-description" label="Description (optional)" value={description} onChange={setDescription} issue={f.issues.description} />
      <TextField id="group-precedence" label="Precedence (optional)" numeric value={precedence} onChange={setPrecedence} issue={f.issues.precedence} hint="Lower wins when a user's groups have roles." />
      <Field>
        <FieldLabel>Role (optional)</FieldLabel>
        <ConsoleSelect label="Role" value={role} onChange={setRole} options={roleOptions} />
        <FieldError errors={err(f.issues.roleArn)} />
      </Field>
    </FormDialog>
  );
}

export function TriggerDialog({ pool, onClose }: { pool: TUserPool; onClose: () => void }) {
  const f = useDialogSave(usePutPool(), "Cognito refused the trigger");
  const functions = useFunctions(true);
  const base = poolBodyOf(pool);
  const free = TRIGGER_NAMES.filter((n) => !base.triggers.some((t) => t.name === n));
  const [name, setName] = useState<(typeof TRIGGER_NAMES)[number]>(free[0] ?? "PreSignUp");
  const [fn, setFn] = useState("");
  const options = (functions.data?.functions ?? []).map((x) => ({ value: x.arn, label: x.name }));
  return (
    <FormDialog
      title="Add trigger"
      description="Cognito calls the function at that moment, with an event it must return. It also needs the function's permission: allow it after adding."
      submitLabel="Add trigger"
      pending={f.pending}
      blocked={!free.length}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(userPoolSchema, { ...base, triggers: [...base.triggers, { name, functionArn: fn }] }, { toast: () => `${TRIGGER_LABELS[name]} trigger added`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not added" />
      <Field>
        <FieldLabel>Trigger</FieldLabel>
        <ConsoleSelect label="Trigger" value={name} onChange={setName} options={free.map((n) => ({ value: n, label: TRIGGER_LABELS[n] }))} />
      </Field>
      <Field data-invalid={Boolean(f.issues["triggers"])}>
        <FieldLabel>Function</FieldLabel>
        {options.length ? <ConsoleSelect label="Function" value={fn} onChange={setFn} options={options} /> : <p className="text-sm">{functions.isPending ? "Loading the functions…" : "No Lambda functions yet: create one on the Lambda pages first."}</p>}
        <FieldError errors={err(f.issues["triggers.0.functionArn"] ?? Object.entries(f.issues).find(([k]) => k.startsWith("triggers"))?.[1])} />
      </Field>
    </FormDialog>
  );
}

export function DomainDialog({ pool, onClose }: { pool: TUserPool; onClose: () => void }) {
  const f = useDialogSave(usePutDomain(), "Cognito refused the domain");
  const [domain, setDomain] = useState("");
  return (
    <FormDialog
      title="Add domain"
      description="A prefix for the pool's OAuth endpoints. On the emulator only the token endpoint answers, at /<domain>/oauth2/token."
      submitLabel="Add domain"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(domainSchema, { poolId: pool.id, domain }, { toast: (r) => `Domain ${r.domain} added`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not added" />
      <TextField id="pool-domain" label="Domain prefix" value={domain} onChange={setDomain} issue={f.issues.domain} hint="Lowercase letters, digits and -." />
    </FormDialog>
  );
}

export function ResourceServerDialog({ pool, server, onClose }: { pool: TUserPool; server: TResourceServer | null; onClose: () => void }) {
  const f = useDialogSave(usePutResourceServer(), "Cognito refused the resource server");
  const [identifier, setIdentifier] = useState(server?.identifier ?? "");
  const [name, setName] = useState(server?.name ?? "");
  const [scopes, setScopes] = useState(server?.scopes.map((s) => `${s.name}: ${s.description}`).join("\n") ?? "read: Read access");
  return (
    <FormDialog
      title={server ? `Edit ${server.name}` : "Create resource server"}
      description="Custom scopes for your API, like https://api.example.com/read, for client credentials tokens."
      submitLabel={server ? "Save" : "Create resource server"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const list = scopes
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => {
            const [n, ...rest] = l.split(":");
            return { name: n.trim(), description: rest.join(":").trim() };
          });
        f.save(resourceServerSchema, { poolId: pool.id, identifier, name, scopes: list }, { toast: () => `Resource server ${name} saved`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      {server ? null : <TextField id="rs-identifier" label="Identifier" value={identifier} onChange={setIdentifier} issue={f.issues.identifier} hint="Usually your API's URL. Scopes are named <identifier>/<scope>." />}
      <TextField id="rs-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      <Field data-invalid={Boolean(Object.keys(f.issues).some((k) => k.startsWith("scopes")))}>
        <FieldLabel htmlFor="rs-scopes">Scopes</FieldLabel>
        <Textarea id="rs-scopes" rows={3} className="font-mono text-[13px]" value={scopes} onChange={(e) => setScopes(e.target.value)} />
        <FieldDescription>One a line, as name: description.</FieldDescription>
        <FieldError errors={err(Object.entries(f.issues).find(([k]) => k.startsWith("scopes"))?.[1])} />
      </Field>
    </FormDialog>
  );
}
