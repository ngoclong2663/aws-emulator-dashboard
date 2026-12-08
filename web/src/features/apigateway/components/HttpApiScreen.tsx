"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { errorMessage } from "@/lib/form-errors";

import { useDeleteAuthorizer, useDeleteHttpApi, useDeleteHttpStage, useDeleteIntegration, useDeleteRoute, useHttpApi } from "../hooks/use-apigateway";
import { sampleOf } from "../hooks/use-send-request";
import { APIS_HREF, AUTH_LABELS, INTEGRATION_LABELS, logGroupHref, throttleText } from "../lib/apigateway";
import type { TDeployment, THttpApi, THttpAuthorizer, THttpIntegration, THttpRoute, THttpStage } from "../types";
import { FunctionsPanel } from "./FunctionsPanel";
import { AuthorizerDialog, DeployDialog, HttpApiDialog, IntegrationDialog, RouteDialog, StageDialog } from "./HttpDialogs";
import { FunctionLink, GatewayNotice, linkClass, mono, none, ROOT, stamp } from "./parts";
import { RequestPanel } from "./RequestPanel";

type TDelete = { what: string; name: string; description: string; run: () => Promise<unknown> } | null;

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
        } catch (e) {
          toast.error(errorMessage(e, `API Gateway refused to delete the ${target.what}`));
        } finally {
          setPending(false);
        }
      }}
    />
  );
  return { ask: setTarget, dialog };
}

function RoutesPanel({ api, onEdit, onDelete }: { api: THttpApi; onEdit: (r: THttpRoute | null) => void; onDelete: (r: THttpRoute) => void }) {
  const integration = (id: string | null) => api.integrations.find((i) => i.id === id);
  const authorizer = (id: string | null) => api.authorizers.find((a) => a.id === id);
  return (
    <ConsoleContainer
      title="Routes"
      counter={`(${api.routes.length})`}
      description="A request takes the most specific route that matches its method and path; $default takes the rest."
      actions={<ConsoleButton onClick={() => onEdit(null)}>Create route</ConsoleButton>}
    >
      <SimpleTable<THttpRoute>
        rows={api.routes}
        keyOf={(r) => r.id}
        empty="No routes: every request gets 404 Not Found."
        columns={[
          { header: "Route", cell: (r) => <span className="font-mono text-[13px] font-bold break-all">{r.key}</span> },
          {
            header: "Integration",
            cell: (r) => {
              const i = integration(r.integrationId);
              if (!i) return <span className="text-counter">None: 404</span>;
              return i.functionName ? (
                <span>
                  {INTEGRATION_LABELS[i.type] ?? i.type}: <FunctionLink name={i.functionName} />
                </span>
              ) : (
                <span className="break-all">
                  {INTEGRATION_LABELS[i.type] ?? i.type}: {i.uri ?? i.id}
                </span>
              );
            },
          },
          {
            header: "Authorization",
            cell: (r) => (r.authorizationType === "NONE" ? "None" : `${AUTH_LABELS[r.authorizationType] ?? r.authorizationType}: ${authorizer(r.authorizerId)?.name ?? r.authorizerId ?? "?"}${r.scopes.length ? ` (scopes ${r.scopes.join(", ")})` : ""}`),
          },
          {
            header: "Actions",
            cell: (r) => (
              <span className="flex gap-3">
                <RowAction label={`Edit route ${r.key}`} onClick={() => onEdit(r)}>
                  Edit
                </RowAction>
                <RowAction label={`Delete route ${r.key}`} onClick={() => onDelete(r)}>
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

function IntegrationsPanel({ api, onEdit, onDelete }: { api: THttpApi; onEdit: (i: THttpIntegration | null) => void; onDelete: (i: THttpIntegration) => void }) {
  return (
    <ConsoleContainer title="Integrations" counter={`(${api.integrations.length})`} description="What a route calls: a Lambda function with the whole request, or a URL." actions={<ConsoleButton onClick={() => onEdit(null)}>Create integration</ConsoleButton>}>
      <SimpleTable<THttpIntegration>
        rows={api.integrations}
        keyOf={(i) => i.id}
        empty="No integrations."
        columns={[
          { header: "ID", cell: (i) => mono(i.id) },
          { header: "Type", cell: (i) => INTEGRATION_LABELS[i.type] ?? i.type },
          { header: "Target", cell: (i) => (i.functionName ? <FunctionLink name={i.functionName} /> : i.uri ? mono(i.uri) : none) },
          { header: "Payload", cell: (i) => (i.type === "AWS_PROXY" ? i.payloadVersion : none) },
          { header: "Used by", cell: (i) => (i.routes.length ? <span className="font-mono text-[13px] break-all">{i.routes.join(", ")}</span> : <span className="text-counter">No route</span>) },
          {
            header: "Actions",
            cell: (i) => (
              <span className="flex gap-3">
                <RowAction label={`Edit integration ${i.id}`} onClick={() => onEdit(i)}>
                  Edit
                </RowAction>
                <RowAction label={`Delete integration ${i.id}`} onClick={() => onDelete(i)}>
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

function AuthorizersPanel({ api, onEdit, onDelete }: { api: THttpApi; onEdit: (a: THttpAuthorizer | null) => void; onDelete: (a: THttpAuthorizer) => void }) {
  return (
    <ConsoleContainer title="Authorizers" counter={`(${api.authorizers.length})`} description="Attach one to a route to decide who may call it." actions={<ConsoleButton onClick={() => onEdit(null)}>Create authorizer</ConsoleButton>}>
      <SimpleTable<THttpAuthorizer>
        rows={api.authorizers}
        keyOf={(a) => a.id}
        empty="No authorizers."
        columns={[
          { header: "Name", cell: (a) => <span className="font-bold break-all">{a.name}</span> },
          { header: "Type", cell: (a) => (a.type === "REQUEST" ? "Lambda" : a.type) },
          { header: "Identity source", cell: (a) => mono(a.identitySource.join(", ")) },
          {
            header: "Checks",
            cell: (a) =>
              a.type === "JWT" ? (
                <span className="break-all">
                  Issuer {a.issuer}; audience {a.audience.join(", ")}
                </span>
              ) : a.functionName ? (
                <span>
                  <FunctionLink name={a.functionName} /> decides{a.simpleResponses ? " (simple answers)" : ""}
                </span>
              ) : (
                none
              ),
          },
          { header: "Routes", cell: (a) => (a.routes.length ? <span className="font-mono text-[13px] break-all">{a.routes.join(", ")}</span> : <span className="text-counter">None</span>) },
          {
            header: "Actions",
            cell: (a) => (
              <span className="flex gap-3">
                <RowAction label={`Edit authorizer ${a.name}`} onClick={() => onEdit(a)}>
                  Edit
                </RowAction>
                <RowAction label={`Delete authorizer ${a.name}`} onClick={() => onDelete(a)}>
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

function StagesPanel({ api, onEdit, onDelete, onDeploy }: { api: THttpApi; onEdit: (s: THttpStage | null) => void; onDelete: (s: THttpStage) => void; onDeploy: () => void }) {
  return (
    <ConsoleContainer
      title="Stages"
      counter={`(${api.stages.length})`}
      description="A stage publishes the API at a URL, with its own throttling, access logs and variables."
      actions={
        <>
          <ConsoleButton onClick={onDeploy} disabled={!api.stages.length}>
            Deploy
          </ConsoleButton>
          <ConsoleButton onClick={() => onEdit(null)}>Create stage</ConsoleButton>
        </>
      }
    >
      <SimpleTable<THttpStage>
        rows={api.stages}
        keyOf={(s) => s.name}
        empty="No stages: the API isn't published yet."
        columns={[
          { header: "Stage", cell: (s) => <span className="font-mono text-[13px] font-bold">{s.name}</span> },
          { header: "URL on the emulator", cell: (s) => <CopyText value={s.url} label={`URL of stage ${s.name}`} /> },
          { header: "Deploys", cell: (s) => (s.autoDeploy ? "Every change (auto)" : s.deploymentId ? `Deployment ${s.deploymentId}` : <span className="text-counter">Nothing yet: 404</span>) },
          {
            header: "Throttling",
            cell: (s) => (
              <span className="flex flex-col">
                <span>{throttleText(s.throttle)}</span>
                {s.routeSettings.map((r) => (
                  <span key={r.routeKey} className="text-sm text-counter">
                    {r.routeKey}: {throttleText(r)}
                  </span>
                ))}
              </span>
            ),
          },
          {
            header: "Access logs",
            cell: (s) =>
              s.accessLog?.logGroup ? (
                <Link href={logGroupHref(s.accessLog.logGroup)} className={`${linkClass} break-all`}>
                  {s.accessLog.logGroup}
                </Link>
              ) : (
                "Off"
              ),
          },
          { header: "Variables", cell: (s) => (Object.keys(s.variables).length ? mono(Object.entries(s.variables).map(([k, v]) => `${k}=${v}`).join(", ")) : none) },
          {
            header: "Actions",
            cell: (s) => (
              <span className="flex gap-3">
                <RowAction label={`Edit stage ${s.name}`} onClick={() => onEdit(s)}>
                  Edit
                </RowAction>
                <RowAction label={`Delete stage ${s.name}`} onClick={() => onDelete(s)}>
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

export function DeploymentsPanel({ deployments, stages }: { deployments: TDeployment[]; stages: { name: string; deploymentId: string | null }[] }) {
  return (
    <ConsoleContainer title="Deployments" counter={`(${deployments.length})`} description="Snapshots of the API; each stage serves one.">
      <SimpleTable<TDeployment>
        rows={deployments.slice(0, 20)}
        keyOf={(d) => d.id}
        empty="No deployments."
        columns={[
          { header: "ID", cell: (d) => mono(d.id) },
          { header: "Served by", cell: (d) => stages.filter((s) => s.deploymentId === d.id).map((s) => s.name).join(", ") || none },
          { header: "Made", cell: (d) => (d.autoDeployed ? "By auto deploy" : "By hand") },
          { header: "Description", cell: (d) => d.description || none },
          { header: "Created", cell: (d) => stamp(d.created) },
        ]}
      />
    </ConsoleContainer>
  );
}

function DetailsPanel({ api }: { api: THttpApi }) {
  const c = api.cors;
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "API ID", value: mono(api.id) },
          { label: "URL on the emulator", value: api.url ? <CopyText value={api.url} label="API URL" /> : none },
          { label: "Endpoint AWS reports", value: <span className="flex flex-col gap-0.5">{api.awsEndpoint ? mono(api.awsEndpoint) : none}<span className="text-xs text-counter">On a port of the emulator&apos;s container that isn&apos;t published: use the URL above</span></span> },
          { label: "CORS", value: c ? `Origins ${c.allowOrigins.join(", ") || "none"}; methods ${c.allowMethods.join(", ") || "none"}; headers ${c.allowHeaders.join(", ") || "none"}${c.maxAge !== null ? `; max age ${c.maxAge} s` : ""}${c.allowCredentials ? "; credentials" : ""}` : "Off" },
          { label: "Description", value: api.description || none },
          { label: "Created", value: stamp(api.created) },
        ]}
      />
    </ConsoleContainer>
  );
}

type TDialog =
  | { kind: "edit" }
  | { kind: "route"; item: THttpRoute | null }
  | { kind: "integration"; item: THttpIntegration | null }
  | { kind: "authorizer"; item: THttpAuthorizer | null }
  | { kind: "stage"; item: THttpStage | null }
  | { kind: "deploy" }
  | { kind: "delete" }
  | null;

export function HttpApiScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useHttpApi(id);
  const removeApi = useDeleteHttpApi();
  const removeRoute = useDeleteRoute();
  const removeIntegration = useDeleteIntegration();
  const removeAuthorizer = useDeleteAuthorizer();
  const removeStage = useDeleteHttpStage();
  const deleting = useDeleting();
  const [dialog, setDialog] = useState<TDialog>(null);
  const api = query.data;
  const close = () => setDialog(null);
  return (
    <DetailPage
      root={ROOT}
      section="APIs"
      sectionHref={APIS_HREF}
      name={api?.name || id || "HTTP API"}
      noun="HTTP API"
      missingCode="API_NOT_FOUND"
      notice={<GatewayNotice />}
      query={query}
      actions={
        api ? (
          <>
            <ConsoleButton onClick={() => setDialog({ kind: "delete" })}>Delete</ConsoleButton>
            <ConsoleButton onClick={() => setDialog({ kind: "edit" })}>Edit</ConsoleButton>
          </>
        ) : null
      }
    >
      {api ? (
        <>
          <RequestPanel
            id={api.id}
            kind="http"
            stages={api.stages.map((s) => s.name)}
            presets={api.routes.map((r) => {
              const [m, p] = r.key === "$default" ? ["GET", "/"] : r.key.split(" ");
              return { label: r.key, ...sampleOf(m === "ANY" ? "GET" : m, p) };
            })}
            urlOf={(s) => api.stages.find((x) => x.name === s)?.url ?? api.url ?? ""}
          />
          <RoutesPanel
            api={api}
            onEdit={(item) => setDialog({ kind: "route", item })}
            onDelete={(r) => deleting.ask({ what: "route", name: r.key, description: "Requests that it matched go to the next best route, or get 404.", run: () => removeRoute.mutateAsync({ apiId: api.id, id: r.id }) })}
          />
          <FunctionsPanel apiId={api.id} functions={api.functions} />
          <IntegrationsPanel
            api={api}
            onEdit={(item) => setDialog({ kind: "integration", item })}
            onDelete={(i) => deleting.ask({ what: "integration", name: i.id, description: i.routes.length ? `Routes use it (${i.routes.join(", ")}): API Gateway refuses until they don't.` : "No route uses it.", run: () => removeIntegration.mutateAsync({ apiId: api.id, id: i.id }) })}
          />
          <AuthorizersPanel
            api={api}
            onEdit={(item) => setDialog({ kind: "authorizer", item })}
            onDelete={(a) => deleting.ask({ what: "authorizer", name: a.name, description: a.routes.length ? `Routes use it (${a.routes.join(", ")}): API Gateway refuses until they don't.` : "No route uses it.", run: () => removeAuthorizer.mutateAsync({ apiId: api.id, id: a.id }) })}
          />
          <StagesPanel
            api={api}
            onEdit={(item) => setDialog({ kind: "stage", item })}
            onDeploy={() => setDialog({ kind: "deploy" })}
            onDelete={(s) => deleting.ask({ what: "stage", name: s.name, description: `Its URL stops answering: ${s.url}`, run: () => removeStage.mutateAsync({ apiId: api.id, name: s.name }) })}
          />
          <DeploymentsPanel deployments={api.deployments} stages={api.stages} />
          <DetailsPanel api={api} />
          {dialog?.kind === "edit" ? <HttpApiDialog api={api} onClose={close} onSaved={() => undefined} /> : null}
          {dialog?.kind === "route" ? <RouteDialog api={api} route={dialog.item} onClose={close} /> : null}
          {dialog?.kind === "integration" ? <IntegrationDialog api={api} integration={dialog.item} onClose={close} /> : null}
          {dialog?.kind === "authorizer" ? <AuthorizerDialog api={api} authorizer={dialog.item} onClose={close} /> : null}
          {dialog?.kind === "stage" ? <StageDialog api={api} stage={dialog.item} onClose={close} /> : null}
          {dialog?.kind === "deploy" ? <DeployDialog id={api.id} kind="http" stages={api.stages.map((s) => s.name)} onClose={close} /> : null}
          {deleting.dialog}
          <ConfirmDeleteDialog
            open={dialog?.kind === "delete"}
            title={`Delete HTTP API ${api.name}?`}
            description="Its routes, integrations, authorizers and stages go with it, and its URLs stop answering. The functions stay."
            confirmText={api.name}
            pending={removeApi.isPending}
            onOpenChange={(open) => setDialog(open ? { kind: "delete" } : null)}
            onConfirm={() =>
              removeApi.mutate(api.id, {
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
