"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Skeleton } from "@/components/ui/skeleton";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";

import { useCredentials, useDeleteIdentityPool, useIdentityPool, usePool, usePools } from "../hooks/use-cognito";
import { IDENTITY_POOLS_HREF } from "../lib/cognito";
import type { TCredentialsResult, TIdentityPool, TIdentityProvider, TIdentityRole } from "../types";
import { IdentityPoolDialog } from "./IdentityDialogs";
import { CheckList, CognitoNotice, IDENTITY_SECTION, mono, none, PoolLink, RoleLink, ROOT, stamp } from "./parts";
import { SignInPanel } from "./SignInPanel";

function CredentialsStep({ identityPoolId, idToken }: { identityPoolId: string; idToken: string }) {
  const get = useCredentials();
  const [result, setResult] = useState<TCredentialsResult | null>(null);
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3">
      <div className="flex flex-wrap items-center gap-3">
        <ConsoleButton
          variant="primary"
          disabled={get.isPending}
          onClick={() => get.mutate({ identityPoolId, idToken }, { onSuccess: setResult, onError: (e) => toast.error(errorMessage(e, "The request couldn't be sent")) })}
        >
          {get.isPending ? "Getting credentials…" : "Get AWS credentials"}
        </ConsoleButton>
        <span className="text-sm text-counter">GetId, then GetCredentialsForIdentity with the ID token, as an app would.</span>
      </div>
      {result ? (
        <div aria-label="Credentials result" className="flex flex-col gap-3">
          <StatusIndicator type={result.result === "granted" ? "success" : "error"}>{result.result === "granted" ? "Granted" : "Refused"}</StatusIndicator>
          <p className="font-bold">{result.verdict}</p>
          <CheckList checks={result.checks} label="Checks for these credentials" />
          {result.result === "granted" ? (
            <KeyValueGrid
              items={[
                { label: "Identity ID", value: result.identityId ? mono(result.identityId) : none },
                { label: "Role", value: result.roleArn ? <RoleLink name={result.roleArn.split("/").pop() ?? result.roleArn} /> : none },
                { label: "Caller (GetCallerIdentity)", value: result.callerArn ? mono(result.callerArn) : none },
                { label: "Access key ID", value: result.accessKeyId ? mono(result.accessKeyId) : none },
                { label: "Expires", value: stamp(result.expiration) },
                { label: "Secret key", value: <span className="text-sm text-counter">Kept on the console&apos;s server, never shown</span> },
              ]}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function CredentialsPanel({ ip }: { ip: TIdentityPool }) {
  const pools = usePools();
  const providerIds = ip.providers.map((p) => p.poolId);
  const all = pools.data?.pools ?? [];
  const ordered = [...all.filter((p) => providerIds.includes(p.id)), ...all.filter((p) => !providerIds.includes(p.id))];
  const [poolId, setPoolId] = useState(providerIds[0] ?? "");
  const chosen = poolId || ordered[0]?.id || "";
  const pool = usePool(chosen);
  if (!all.length && !pools.isPending)
    return (
      <ConsoleContainer title="Get AWS credentials as a user" description="It needs a user pool to sign in with: create one on the User pools page.">
        <p className="text-sm">No user pools yet.</p>
      </ConsoleContainer>
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="max-w-xl">
        <ConsoleSelect
          label="User pool to sign in with"
          value={chosen}
          onChange={setPoolId}
          options={ordered.map((p) => ({ value: p.id, label: `${p.name}${providerIds.includes(p.id) ? " (a provider)" : " (not a provider)"}` }))}
        />
      </div>
      {pool.data ? (
        <SignInPanel
          key={pool.data.id}
          pool={pool.data}
          title="Get AWS credentials as a user"
          description="Sign in to the user pool, then trade the ID token for credentials. The password and tokens stay on this page and the console's server."
          after={(r) => (r.idToken ? <CredentialsStep identityPoolId={ip.id} idToken={r.idToken} /> : null)}
        />
      ) : (
        <Skeleton className="h-40 w-full rounded-container" />
      )}
    </div>
  );
}

function RolePanel({ title, role, empty }: { title: string; role: TIdentityRole | null; empty: string }) {
  if (!role)
    return (
      <ConsoleContainer title={title}>
        <p className="text-sm">{empty}</p>
      </ConsoleContainer>
    );
  return (
    <ConsoleContainer title={title} description="What the role's trust policy lets Cognito do, against what it needs for this identity pool.">
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          Role: <RoleLink name={role.name} />
        </p>
        <CheckList checks={role.checks} label={`Trust checks for ${role.name}`} />
        {role.subVariable.length ? (
          <p className="max-w-[75ch] text-sm">
            {role.subVariable.join(", ")} use{role.subVariable.length === 1 ? "s" : ""} {"${cognito-identity.amazonaws.com:sub}"}, which the emulator doesn&apos;t replace: those statements match nothing here.
          </p>
        ) : null}
        {role.trust ? (
          <details className="text-sm">
            <summary className="cursor-pointer font-bold text-link">Trust policy</summary>
            <div className="mt-2">
              <JsonBlock text={role.trust} label={`Trust policy of ${role.name}`} />
            </div>
          </details>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

export function IdentityPoolScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useIdentityPool(id);
  const remove = useDeleteIdentityPool();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const ip = query.data;
  return (
    <DetailPage
      root={ROOT}
      section={IDENTITY_SECTION.label}
      sectionHref={IDENTITY_SECTION.href}
      name={ip?.name ?? (id || "Identity pool")}
      noun="identity pool"
      missingCode="IDENTITY_POOL_NOT_FOUND"
      notice={<CognitoNotice />}
      query={query}
      actions={
        ip ? (
          <>
            <ConsoleButton onClick={() => setDialog("delete")}>Delete</ConsoleButton>
            <ConsoleButton onClick={() => setDialog("edit")}>Edit</ConsoleButton>
          </>
        ) : null
      }
    >
      {ip ? (
        <>
          <CredentialsPanel ip={ip} />
          <ConsoleContainer title="User pool providers" counter={`(${ip.providers.length})`} description="Users of these pools, signed in with these app clients, may get credentials.">
            <SimpleTable<TIdentityProvider>
              rows={ip.providers}
              keyOf={(p) => `${p.providerName}-${p.clientId}`}
              empty="No providers: GetId refuses every sign-in. Edit the pool to add a user pool."
              columns={[
                { header: "User pool", cell: (p) => <PoolLink id={p.poolId} name={p.poolId} /> },
                { header: "App client", cell: (p) => (p.clientId ? mono(p.clientId) : none) },
                { header: "Provider name", cell: (p) => mono(p.providerName) },
              ]}
            />
          </ConsoleContainer>
          <RolePanel title="Authenticated role" role={ip.authenticated} empty="None: signed-in users get no credentials. Edit the pool to set one." />
          {ip.allowUnauthenticated || ip.unauthenticated ? <RolePanel title="Guest role" role={ip.unauthenticated} empty="None." /> : null}
          <ConsoleContainer
            title="The trust policy a role needs"
            description="For a role this identity pool gives credentials for. Create the role on the IAM pages with it."
            actions={<CopyText value={ip.trustTemplate} label="trust policy" iconOnly />}
          >
            <JsonBlock text={ip.trustTemplate} label="Trust policy for this identity pool" />
          </ConsoleContainer>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "ID", value: <CopyText value={ip.id} label="identity pool ID" /> },
                { label: "Guests", value: ip.allowUnauthenticated ? "Allowed" : "Not allowed" },
                { label: "Basic (classic) flow", value: ip.classicFlow ? "On" : "Off" },
              ]}
            />
          </ConsoleContainer>
          <PairsPanel title="Tags" pairs={ip.tags} empty="No tags." />
          {dialog === "edit" ? <IdentityPoolDialog pool={ip} onClose={() => setDialog(null)} onSaved={() => undefined} /> : null}
          <ConfirmDeleteDialog
            open={dialog === "delete"}
            title={`Delete identity pool ${ip.name}?`}
            description="Its identities go with it; credentials already given last until they expire. The roles stay."
            confirmText={ip.name}
            pending={remove.isPending}
            onOpenChange={(open) => setDialog(open ? "delete" : null)}
            onConfirm={() =>
              remove.mutate(ip.id, {
                onSuccess: () => {
                  toast.success(`Identity pool ${ip.name} deleted`);
                  router.push(IDENTITY_POOLS_HREF);
                },
                onError: (e) => toast.error(errorMessage(e, "Cognito refused to delete the identity pool")),
              })
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
