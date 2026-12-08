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
import { FormDialog } from "@/components/console/FormDialog";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Checkbox } from "@/components/ui/checkbox";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";

import { useDeleteRestApi, usePutRestStage, useRestApi } from "../hooks/use-apigateway";
import { useDialogSave } from "../hooks/use-dialog-save";
import { sampleOf } from "../hooks/use-send-request";
import { APIS_HREF, AUTH_LABELS, INTEGRATION_LABELS, PLANS_HREF, throttleText } from "../lib/apigateway";
import { numberOf } from "../lib/form";
import { restStageSchema } from "../schemas/apigateway-schemas";
import type { TPlanRef, TRestApi, TRestAuthorizer, TRestMethod, TRestStage } from "../types";
import { FunctionsPanel } from "./FunctionsPanel";
import { DeploymentsPanel } from "./HttpApiScreen";
import { DeployDialog } from "./HttpDialogs";
import { FunctionLink, GatewayNotice, linkClass, mono, none, Refused, ROOT, stamp, TextField } from "./parts";
import { RequestPanel } from "./RequestPanel";

type TMethodRow = TRestMethod & { path: string; depth: number };

function ResourcesPanel({ api }: { api: TRestApi }) {
  const authorizer = (id: string | null) => api.authorizers.find((a) => a.id === id)?.name ?? id ?? "?";
  const rows: TMethodRow[] = api.resources.flatMap((r) => {
    const depth = r.path === "/" ? 0 : r.path.split("/").length - 1;
    return r.methods.length ? r.methods.map((m) => ({ ...m, path: r.path, depth })) : [{ method: "", authorizationType: "", authorizerId: null, apiKeyRequired: false, integration: null, path: r.path, depth }];
  });
  return (
    <ConsoleContainer title="Resources and methods" counter={`(${rows.filter((r) => r.method).length})`} description="A REST API is a tree of paths, each with its methods. Change them with Terraform, OpenAPI or the CLI, then deploy.">
      <SimpleTable<TMethodRow>
        rows={rows}
        keyOf={(r) => `${r.path} ${r.method}`}
        empty="No resources."
        columns={[
          {
            header: "Resource",
            cell: (r) => (
              <span className="font-mono text-[13px] break-all" style={{ paddingLeft: `${r.depth * 0.75}rem` }}>
                {r.path}
              </span>
            ),
          },
          { header: "Method", cell: (r) => (r.method ? <span className="font-mono text-[13px] font-bold">{r.method}</span> : <span className="text-counter">No methods</span>) },
          {
            header: "Integration",
            cell: (r) =>
              !r.method ? null : !r.integration ? (
                <span className="text-counter">None: 500</span>
              ) : r.integration.functionName ? (
                <span>
                  {INTEGRATION_LABELS[r.integration.type] ?? r.integration.type}: <FunctionLink name={r.integration.functionName} />
                </span>
              ) : (
                <span className="break-all">
                  {INTEGRATION_LABELS[r.integration.type] ?? r.integration.type}
                  {r.integration.uri ? `: ${r.integration.uri}` : ""}
                </span>
              ),
          },
          { header: "Authorization", cell: (r) => (!r.method ? null : r.authorizationType === "NONE" ? "None" : `${AUTH_LABELS[r.authorizationType] ?? r.authorizationType}${r.authorizerId ? `: ${authorizer(r.authorizerId)}` : ""}`) },
          { header: "API key", cell: (r) => (!r.method ? null : r.apiKeyRequired ? "Required" : "No") },
        ]}
      />
    </ConsoleContainer>
  );
}

function AuthorizersPanel({ authorizers }: { authorizers: TRestAuthorizer[] }) {
  if (!authorizers.length) return null;
  return (
    <ConsoleContainer title="Authorizers" counter={`(${authorizers.length})`}>
      <SimpleTable<TRestAuthorizer>
        rows={authorizers}
        keyOf={(a) => a.id}
        empty="No authorizers."
        columns={[
          { header: "Name", cell: (a) => <span className="font-bold break-all">{a.name}</span> },
          { header: "Type", cell: (a) => (a.type === "TOKEN" ? "Lambda (token)" : a.type === "REQUEST" ? "Lambda (request)" : a.type === "COGNITO_USER_POOLS" ? "Cognito user pool" : a.type) },
          { header: "Identity source", cell: (a) => (a.identitySource ? mono(a.identitySource) : none) },
          { header: "Decided by", cell: (a) => (a.functionName ? <FunctionLink name={a.functionName} /> : a.providerArns.length ? mono(a.providerArns.map((p) => p.split("/").pop()).join(", ")) : none) },
          { header: "Cached for", cell: (a) => (a.ttl === null ? none : `${a.ttl} s`) },
        ]}
      />
    </ConsoleContainer>
  );
}

function StagesPanel({ api, onThrottle, onDeploy }: { api: TRestApi; onThrottle: (s: TRestStage) => void; onDeploy: () => void }) {
  const methods = api.resources.flatMap((r) => r.methods.map((m) => `${m.method} ${r.path}`));
  return (
    <ConsoleContainer
      title="Stages"
      counter={`(${api.stages.length})`}
      description="A stage serves one deployment: changes reach callers only when you deploy again."
      actions={
        <ConsoleButton variant="primary" onClick={onDeploy}>
          Deploy API
        </ConsoleButton>
      }
    >
      <SimpleTable<TRestStage>
        rows={api.stages}
        keyOf={(s) => s.name}
        empty="No stages: deploy the API to one."
        columns={[
          { header: "Stage", cell: (s) => <span className="font-mono text-[13px] font-bold">{s.name}</span> },
          { header: "URL on the emulator", cell: (s) => <CopyText value={s.url} label={`URL of stage ${s.name}`} /> },
          {
            header: "Deployment",
            cell: (s) => {
              const missing = methods.filter((m) => !s.deployed.includes(m));
              return (
                <span className="flex flex-col">
                  <span className="font-mono text-[13px]">{s.deploymentId ?? "-"}</span>
                  {missing.length ? <StatusIndicator type="warning">Not deployed yet: {missing.join(", ")}</StatusIndicator> : <span className="text-sm text-counter">Has every method</span>}
                </span>
              );
            },
          },
          {
            header: "Throttling",
            cell: (s) =>
              s.methodSettings.length ? (
                <span className="flex flex-col">
                  {s.methodSettings.map((m) => (
                    <span key={m.path}>
                      {m.path === "*/*" ? "Every method" : m.path}: {throttleText(m)}
                    </span>
                  ))}
                </span>
              ) : (
                throttleText(null)
              ),
          },
          { header: "Variables", cell: (s) => (Object.keys(s.variables).length ? mono(Object.entries(s.variables).map(([k, v]) => `${k}=${v}`).join(", ")) : none) },
          {
            header: "Actions",
            cell: (s) => (
              <RowAction label={`Throttling of stage ${s.name}`} onClick={() => onThrottle(s)}>
                Throttling
              </RowAction>
            ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}

function PlansPanel({ plans }: { plans: TPlanRef[] }) {
  return (
    <ConsoleContainer
      title="Usage plans"
      counter={`(${plans.length})`}
      description="A method that requires an API key serves only keys in a plan for its stage; the plan's throttle and quota apply to each key."
      actions={
        <Link href={PLANS_HREF} className={linkClass}>
          Manage usage plans
        </Link>
      }
    >
      <SimpleTable<TPlanRef>
        rows={plans}
        keyOf={(p) => p.id}
        empty="No usage plan covers this API's stages."
        columns={[
          { header: "Plan", cell: (p) => <span className="font-bold break-all">{p.name}</span> },
          { header: "Stages", cell: (p) => p.stages.join(", ") },
          { header: "Throttle", cell: (p) => (p.throttle ? throttleText(p.throttle) : "None") },
          { header: "Quota", cell: (p) => (p.quota ? `${p.quota.limit.toLocaleString("en-US")} a ${p.quota.period.toLowerCase()}` : "None") },
          { header: "Keys", cell: (p) => (p.keys.length ? p.keys.map((k) => k.name).join(", ") : <span className="text-counter">None</span>) },
        ]}
      />
    </ConsoleContainer>
  );
}

function ThrottleDialog({ api, stage, onClose }: { api: TRestApi; stage: TRestStage; onClose: () => void }) {
  const f = useDialogSave(usePutRestStage(), "API Gateway refused the throttling");
  const all = stage.methodSettings.find((m) => m.path === "*/*");
  const [on, setOn] = useState(Boolean(all));
  const [rate, setRate] = useState(String(all?.rate ?? 100));
  const [burst, setBurst] = useState(String(all?.burst ?? 50));
  return (
    <FormDialog
      title={`Throttling of stage ${stage.name}`}
      description="A limit for every method of the stage. Past it, callers get 429 Too Many Requests."
      submitLabel="Save"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(restStageSchema, { id: api.id, stage: stage.name, throttle: on ? { rate: numberOf(rate), burst: numberOf(burst) } : null }, { toast: () => `Throttling of ${stage.name} saved`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the throttling" />
      <label className="flex cursor-pointer items-start gap-2">
        <Checkbox className="mt-0.5" checked={on} onCheckedChange={(v) => setOn(Boolean(v))} />
        <span>
          <span className="block font-bold">Throttle every method</span>
          <span className="text-xs text-counter">Without it the account&apos;s limits apply (10,000 a second, burst 5,000)</span>
        </span>
      </label>
      {on ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="rest-rate" label="Rate (requests a second)" value={rate} onChange={setRate} issue={f.issues["throttle.rate"]} numeric />
            <TextField id="rest-burst" label="Burst" value={burst} onChange={setBurst} issue={f.issues["throttle.burst"]} numeric />
          </div>
          <ConsoleAlert type="warning">The emulator doesn&apos;t throttle a REST API&apos;s methods when the rate or burst is 0. Use 1 to see 429s.</ConsoleAlert>
        </>
      ) : null}
    </FormDialog>
  );
}

function DetailsPanel({ api }: { api: TRestApi }) {
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "API ID", value: mono(api.id) },
          { label: "URL on the emulator", value: api.url ? <span className="flex flex-col gap-0.5"><CopyText value={api.url} label="API URL" /><span className="text-xs text-counter">Add /&lt;stage&gt;/&lt;path&gt;</span></span> : none },
          { label: "URL on AWS", value: api.awsEndpoint ? mono(api.awsEndpoint) : none },
          { label: "Endpoint type", value: api.endpointType ?? none },
          { label: "API key source", value: api.apiKeySource === "AUTHORIZER" ? "From the authorizer" : "The x-api-key header" },
          { label: "Description", value: api.description || none },
          { label: "Created", value: stamp(api.created) },
        ]}
      />
    </ConsoleContainer>
  );
}

function prettyPolicy(policy: string): string {
  try {
    return JSON.stringify(JSON.parse(policy), null, 2);
  } catch {
    return policy;
  }
}

type TDialog = { kind: "throttle"; stage: TRestStage } | { kind: "deploy" } | { kind: "delete" } | null;

export function RestApiScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useRestApi(id);
  const remove = useDeleteRestApi();
  const [dialog, setDialog] = useState<TDialog>(null);
  const api = query.data;
  const close = () => setDialog(null);
  return (
    <DetailPage
      root={ROOT}
      section="APIs"
      sectionHref={APIS_HREF}
      name={api?.name || id || "REST API"}
      noun="REST API"
      missingCode="API_NOT_FOUND"
      notice={<GatewayNotice />}
      query={query}
      actions={api ? <ConsoleButton onClick={() => setDialog({ kind: "delete" })}>Delete</ConsoleButton> : null}
    >
      {api ? (
        <>
          <RequestPanel
            id={api.id}
            kind="rest"
            stages={api.stages.map((s) => s.name)}
            presets={api.resources.flatMap((r) => r.methods.map((m) => ({ label: `${m.method} ${r.path}`, ...sampleOf(m.method === "ANY" ? "GET" : m.method, r.path) })))}
            urlOf={(s) => api.stages.find((x) => x.name === s)?.url ?? api.url ?? ""}
          />
          <ResourcesPanel api={api} />
          <FunctionsPanel apiId={api.id} functions={api.functions} />
          <StagesPanel api={api} onThrottle={(stage) => setDialog({ kind: "throttle", stage })} onDeploy={() => setDialog({ kind: "deploy" })} />
          <PlansPanel plans={api.plans} />
          <AuthorizersPanel authorizers={api.authorizers} />
          <DeploymentsPanel deployments={api.deployments} stages={api.stages} />
          {api.policy ? (
            <ConsoleContainer title="Resource policy" description="Who may call the API. A Deny for execute-api:Invoke gives 403 Forbidden.">
              <JsonBlock text={prettyPolicy(api.policy)} label="Resource policy" />
            </ConsoleContainer>
          ) : null}
          <DetailsPanel api={api} />
          {dialog?.kind === "throttle" ? <ThrottleDialog api={api} stage={dialog.stage} onClose={close} /> : null}
          {dialog?.kind === "deploy" ? <DeployDialog id={api.id} kind="rest" stages={api.stages.map((s) => s.name)} onClose={close} /> : null}
          <ConfirmDeleteDialog
            open={dialog?.kind === "delete"}
            title={`Delete REST API ${api.name}?`}
            description="Its resources, methods, stages and deployments go with it, and its URLs stop answering. The functions and API keys stay."
            confirmText={api.name}
            pending={remove.isPending}
            onOpenChange={(open) => setDialog(open ? { kind: "delete" } : null)}
            onConfirm={() =>
              remove.mutate(api.id, {
                onSuccess: () => {
                  toast.success(`API ${api.name} deleted`);
                  router.push(APIS_HREF);
                },
                onError: (e) => toast.error(errorMessage(e, "API Gateway refused to delete the API")),
              })
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
