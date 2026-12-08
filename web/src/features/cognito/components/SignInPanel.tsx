"use client";

import { useState, type ReactNode } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { CopyText } from "@/components/console/CopyText";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { issuesOf } from "@/features/apigateway/lib/form";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";

import { useSignIn } from "../hooks/use-cognito";
import { policyText } from "../lib/cognito";
import { signInSchema } from "../schemas/cognito-schemas";
import type { TSignInResult, TUserPool } from "../types";
import { CheckList } from "./parts";

const RESULT_TYPES = { "signed-in": "success", challenge: "warning", refused: "error" } as const;
const RESULT_WORDS = { "signed-in": "Signed in", challenge: "Challenge", refused: "Refused" } as const;

function PasswordField({ id, label, value, onChange, issue, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; issue?: string; hint?: string }) {
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} type="password" autoComplete="off" value={value} aria-invalid={Boolean(issue)} onChange={(e) => onChange(e.target.value)} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      <FieldError errors={issue ? [{ message: issue }] : []} />
    </Field>
  );
}

function Tokens({ r }: { r: TSignInResult }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {r.idToken ? (
          <span className="inline-flex items-center gap-1.5">
            <CopyText value={r.idToken} label="ID token" iconOnly /> ID token
          </span>
        ) : null}
        {r.accessToken ? (
          <span className="inline-flex items-center gap-1.5">
            <CopyText value={r.accessToken} label="access token" iconOnly /> Access token
          </span>
        ) : null}
        <span className="text-counter">{r.hasRefreshToken ? "A refresh token came too; the console doesn't show it." : "No refresh token."}</span>
      </div>
      <p className="max-w-[75ch] text-sm text-counter">The tokens stay on this page and go nowhere else. Paste the access token in an API&apos;s request panel as Authorization: Bearer … to try a JWT authorizer.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {r.id ? (
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-bold">ID token claims: who the user is</span>
            <JsonBlock text={JSON.stringify(r.id.claims, null, 2)} label="ID token claims" />
          </div>
        ) : null}
        {r.access ? (
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-bold">Access token claims: what they may do</span>
            <JsonBlock text={JSON.stringify(r.access.claims, null, 2)} label="Access token claims" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

type SignInPanelProps = {
  pool: TUserPool;
  title?: string;
  description?: string;
  /** More to show under a successful sign-in: the identity pool page gets credentials with the ID token. */
  after?: (r: TSignInResult) => ReactNode;
};

/** Sign a user in with an app client's password flow; a refusal comes back with the checks that explain it. */
export function SignInPanel({ pool, title = "Sign in as a user", description, after }: SignInPanelProps) {
  const signIn = useSignIn();
  const usable = pool.clients.filter((c) => c.signIn);
  const [picked, setPicked] = useState("");
  // The first client that signs in with a password, until one is picked; a client made later shows up.
  const clientId = pool.clients.some((c) => c.id === picked) ? picked : (usable[0]?.id ?? pool.clients[0]?.id ?? "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<TSignInResult | null>(null);
  const asking = result?.challenge === "NEW_PASSWORD_REQUIRED" && result.result !== "signed-in";
  const run = () => {
    const parsed = signInSchema.safeParse({ poolId: pool.id, clientId, username, password, newPassword: asking && newPassword ? newPassword : undefined });
    if (!parsed.success) return setIssues(issuesOf(parsed.error));
    setIssues({});
    setProblem(null);
    signIn.mutate(parsed.data, {
      onSuccess: (r) => {
        setResult(r);
        if (r.result === "signed-in") setNewPassword("");
      },
      onError: (e) => setProblem(errorMessage(e, "The sign-in couldn't be sent")),
    });
  };
  if (!pool.clients.length)
    return (
      <ConsoleContainer title={title} description="Signing in needs an app client: create one in the App clients panel.">
        <p className="text-sm">No app clients yet.</p>
      </ConsoleContainer>
    );
  return (
    <ConsoleContainer
      title={title}
      description={description ?? "As an app would, with the client's password flow. The password goes to Cognito through the console's server and is never kept."}
      actions={
        <ConsoleButton variant="primary" onClick={run} disabled={signIn.isPending}>
          {signIn.isPending ? "Signing in…" : "Sign in"}
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-4">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <Refused problem={problem} title="Not sent" />
          <div className="grid gap-4 md:grid-cols-3">
            <Field>
              <FieldLabel>App client</FieldLabel>
              <ConsoleSelect label="App client" value={clientId} onChange={setPicked} options={pool.clients.map((c) => ({ value: c.id, label: `${c.name}${c.signIn ? "" : " (no password flow)"}` }))} />
            </Field>
            <TextField id="si-username" label={pool.usernameAttributes.includes("email") ? "Email address" : "Username"} value={username} onChange={setUsername} issue={issues.username} />
            <PasswordField id="si-password" label="Password" value={password} onChange={setPassword} issue={issues.password} />
          </div>
          {asking ? <PasswordField id="si-new-password" label="New password" value={newPassword} onChange={setNewPassword} issue={issues.newPassword} hint={`${policyText(pool.passwordPolicy)}.`} /> : null}
          <button type="submit" hidden />
        </form>
        {result ? (
          <div aria-label="Sign-in result" className="flex flex-col gap-3 border-t border-border pt-3">
            <StatusIndicator type={RESULT_TYPES[result.result]}>{RESULT_WORDS[result.result]}</StatusIndicator>
            <p className="font-bold">{result.verdict}</p>
            <CheckList checks={result.checks} label="Checks for this sign-in" />
            {result.result === "signed-in" ? (
              <>
                <Tokens r={result} />
                {after?.(result)}
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}
