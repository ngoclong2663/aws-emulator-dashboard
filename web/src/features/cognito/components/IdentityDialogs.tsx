"use client";

import { useState } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { useRoles } from "@/features/iam/hooks/use-iam-queries";

import { usePool, usePools, usePutIdentityPool } from "../hooks/use-cognito";
import { identityPoolSchema } from "../schemas/cognito-schemas";
import type { TIdentityPool } from "../types";
import { Toggle } from "./parts";

type TProvider = { key: number; poolId: string; clientId: string };

function ProviderRow({ value, onChange, onRemove, index }: { value: TProvider; onChange: (p: TProvider) => void; onRemove: () => void; index: number }) {
  const pools = usePools();
  const pool = usePool(value.poolId);
  const poolOptions = (pools.data?.pools ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.id})` }));
  const clientOptions = (pool.data?.clients ?? []).map((c) => ({ value: c.id, label: c.name }));
  return (
    <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
      <Field>
        <FieldLabel>User pool</FieldLabel>
        <ConsoleSelect label={`User pool of provider ${index + 1}`} value={value.poolId} onChange={(poolId) => onChange({ ...value, poolId, clientId: "" })} options={poolOptions} />
      </Field>
      <Field>
        <FieldLabel>App client</FieldLabel>
        {clientOptions.length ? (
          <ConsoleSelect label={`App client of provider ${index + 1}`} value={value.clientId} onChange={(clientId) => onChange({ ...value, clientId })} options={clientOptions} />
        ) : (
          <p className="text-sm">{value.poolId ? (pool.isPending ? "Loading…" : "The pool has no app clients.") : "Pick a user pool."}</p>
        )}
      </Field>
      <ConsoleButton type="button" onClick={onRemove}>
        Remove
      </ConsoleButton>
    </div>
  );
}

type IdentityPoolDialogProps = { pool: TIdentityPool | null; onClose: () => void; onSaved: (id: string) => void };

/** Create an identity pool, or change its providers and roles. */
export function IdentityPoolDialog({ pool, onClose, onSaved }: IdentityPoolDialogProps) {
  const f = useDialogSave(usePutIdentityPool(), "Cognito refused the identity pool");
  const roles = useRoles(true);
  const [name, setName] = useState(pool?.name ?? "");
  const [guests, setGuests] = useState(pool?.allowUnauthenticated ?? false);
  const [providers, setProviders] = useState<TProvider[]>(pool?.providers.map((p, i) => ({ key: i, poolId: p.poolId, clientId: p.clientId })) ?? []);
  const [authRole, setAuthRole] = useState(pool?.authenticated?.arn ?? "");
  const [guestRole, setGuestRole] = useState(pool?.unauthenticated?.arn ?? "");
  const roleOptions = [{ value: "", label: "No role" }, ...(roles.data?.roles ?? []).map((r) => ({ value: r.arn, label: r.name }))];
  const providerIssue = Object.entries(f.issues).find(([k]) => k.startsWith("providers"))?.[1];
  return (
    <FormDialog
      title={pool ? `Edit ${pool.name}` : "Create identity pool"}
      description="Turns a user pool sign-in into temporary AWS credentials for a role. The role's trust policy must name this identity pool."
      submitLabel={pool ? "Save" : "Create identity pool"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(
          identityPoolSchema,
          {
            id: pool?.id,
            name,
            allowUnauthenticated: guests,
            providers: providers.map(({ poolId, clientId }) => ({ poolId, clientId })),
            authenticatedRoleArn: authRole || null,
            unauthenticatedRoleArn: guests && guestRole ? guestRole : null,
          },
          { toast: () => (pool ? `Identity pool ${name} saved` : `Identity pool ${name} created`), then: (r) => (onSaved(r.id), onClose()) },
        );
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      <TextField id="ip-name" label="Name" value={name} onChange={setName} issue={f.issues.name} hint="Letters, digits, spaces and _." />
      <Field data-invalid={Boolean(providerIssue)}>
        <FieldLabel>User pool providers</FieldLabel>
        <div className="flex flex-col gap-3">
          {providers.map((p, i) => (
            <ProviderRow key={p.key} index={i} value={p} onChange={(next) => setProviders(providers.map((x) => (x.key === p.key ? next : x)))} onRemove={() => setProviders(providers.filter((x) => x.key !== p.key))} />
          ))}
          <div>
            <ConsoleButton type="button" onClick={() => setProviders([...providers, { key: Date.now(), poolId: "", clientId: "" }])}>
              Add user pool
            </ConsoleButton>
          </div>
        </div>
        <FieldDescription>Users of these pools, signed in with these clients, may get credentials.</FieldDescription>
        <FieldError errors={providerIssue ? [{ message: providerIssue }] : []} />
      </Field>
      <Field>
        <FieldLabel>Authenticated role</FieldLabel>
        <ConsoleSelect label="Authenticated role" value={authRole} onChange={setAuthRole} options={roleOptions} />
        <FieldDescription>Signed-in users get it. Its page on the identity pool shows the trust policy it needs.</FieldDescription>
        <FieldError errors={f.issues.authenticatedRoleArn ? [{ message: f.issues.authenticatedRoleArn }] : []} />
      </Field>
      <Toggle label="Allow guests (unauthenticated identities)" hint="Not measured on the emulator." checked={guests} onChange={setGuests} />
      {guests ? (
        <Field>
          <FieldLabel>Guest role</FieldLabel>
          <ConsoleSelect label="Guest role" value={guestRole} onChange={setGuestRole} options={roleOptions} />
        </Field>
      ) : null}
    </FormDialog>
  );
}
