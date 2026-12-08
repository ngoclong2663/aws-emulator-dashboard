"use client";

import { useState } from "react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useFunctions } from "@/features/lambda/hooks/use-lambda";

import { useDeploy, usePutAuthorizer, usePutHttpApi, usePutHttpStage, usePutIntegration, usePutRoute } from "../hooks/use-apigateway";
import { useDialogSave } from "../hooks/use-dialog-save";
import { INTEGRATION_LABELS } from "../lib/apigateway";
import { numberOf } from "../lib/form";
import { authorizerSchema, deploySchema, httpApiSchema, httpStageSchema, integrationSchema, PAYLOAD_VERSIONS, ROUTE_METHODS, routeSchema } from "../schemas/apigateway-schemas";
import type { THttpApi, THttpAuthorizer, THttpIntegration, THttpRoute, THttpStage } from "../types";
import { err, listOf, Refused, TextField } from "./parts";

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (on: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2">
      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(on) => onChange(Boolean(on))} />
      <span>
        <span className="block font-bold">{label}</span>
        {hint ? <span className="text-xs text-counter">{hint}</span> : null}
      </span>
    </label>
  );
}

function FunctionSelect({ value, onChange, issue }: { value: string; onChange: (v: string) => void; issue?: string }) {
  const query = useFunctions();
  const options = (query.data?.functions ?? []).map((f) => ({ value: f.name, label: f.name }));
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel>Function</FieldLabel>
      {options.length ? (
        <ConsoleSelect label="Function" value={value} onChange={onChange} options={options} />
      ) : (
        <p className="text-sm">{query.isPending ? "Loading the functions…" : query.isError ? "The functions couldn't be listed." : "No Lambda functions yet: create one on the Lambda pages first."}</p>
      )}
      <FieldError errors={err(issue)} />
    </Field>
  );
}

type TApiDialogProps = { api: THttpApi | null; onClose: () => void; onSaved: (id: string) => void };

/** Create an HTTP API (with a $default stage that deploys every change), or change its name, description and CORS. */
export function HttpApiDialog({ api, onClose, onSaved }: TApiDialogProps) {
  const f = useDialogSave(usePutHttpApi(), "API Gateway refused the API");
  const [name, setName] = useState(api?.name ?? "");
  const [description, setDescription] = useState(api?.description ?? "");
  const [defaultStage, setDefaultStage] = useState(true);
  const [cors, setCors] = useState(Boolean(api?.cors));
  const [origins, setOrigins] = useState(api?.cors?.allowOrigins.join(", ") ?? "");
  const [methods, setMethods] = useState(api?.cors?.allowMethods.join(", ") ?? "GET, POST");
  const [headers, setHeaders] = useState(api?.cors?.allowHeaders.join(", ") ?? "authorization, content-type");
  const [maxAge, setMaxAge] = useState(api?.cors?.maxAge === null || api?.cors?.maxAge === undefined ? "300" : String(api.cors.maxAge));
  const [credentials, setCredentials] = useState(api?.cors?.allowCredentials ?? false);
  return (
    <FormDialog
      title={api ? `Edit ${api.name}` : "Create HTTP API"}
      description={api ? undefined : "An HTTP API: routes, integrations and stages. Add routes on its page."}
      submitLabel={api ? "Save" : "Create API"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(
          httpApiSchema,
          {
            id: api?.id,
            name,
            description,
            defaultStage,
            cors: cors ? { allowOrigins: listOf(origins), allowMethods: listOf(methods).map((m) => m.toUpperCase()), allowHeaders: listOf(headers), exposeHeaders: api?.cors?.exposeHeaders ?? [], maxAge: maxAge.trim() ? Number(maxAge) : null, allowCredentials: credentials } : null,
          },
          { toast: () => (api ? `API ${name} saved` : `API ${name} created`), then: (r) => (onSaved(r.id), onClose()) },
        );
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the API" />
      <TextField id="api-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      <TextField id="api-description" label="Description (optional)" value={description} onChange={setDescription} issue={f.issues.description} />
      {api ? null : <Toggle checked={defaultStage} onChange={setDefaultStage} label="Create a $default stage with auto deploy" hint="It serves the API at its root URL and deploys every change at once" />}
      <Toggle checked={cors} onChange={setCors} label="CORS" hint="API Gateway answers browsers' preflight requests itself and adds the access-control headers" />
      {cors ? (
        <>
          <TextField id="cors-origins" label="Allowed origins" value={origins} onChange={setOrigins} issue={f.issues["cors.allowOrigins"] ?? f.issues["cors.allowOrigins.0"]} placeholder="https://app.example" hint="Comma-separated; * allows any origin." mono />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="cors-methods" label="Allowed methods" value={methods} onChange={setMethods} issue={f.issues["cors.allowMethods"] ?? Object.entries(f.issues).find(([k]) => k.startsWith("cors.allowMethods."))?.[1]} mono />
            <TextField id="cors-headers" label="Allowed headers" value={headers} onChange={setHeaders} issue={f.issues["cors.allowHeaders"]} mono />
          </div>
          <TextField id="cors-age" label="Max age (seconds)" value={maxAge} onChange={setMaxAge} issue={f.issues["cors.maxAge"]} numeric hint="How long a browser may keep a preflight's answer." />
          <Toggle checked={credentials} onChange={setCredentials} label="Allow credentials" hint="Cookies and Authorization headers on cross-origin calls; needs named origins, not *" />
        </>
      ) : null}
    </FormDialog>
  );
}

type TRouteDialogProps = { api: THttpApi; route: THttpRoute | null; onClose: () => void };

export function RouteDialog({ api, route, onClose }: TRouteDialogProps) {
  const f = useDialogSave(usePutRoute(), "API Gateway refused the route");
  const split = route && route.key !== "$default" ? route.key.split(" ") : null;
  const [isDefault, setIsDefault] = useState(route?.key === "$default");
  const [method, setMethod] = useState<(typeof ROUTE_METHODS)[number]>((split?.[0] as (typeof ROUTE_METHODS)[number]) ?? "GET");
  const [path, setPath] = useState(split?.[1] ?? "/");
  const [integrationId, setIntegrationId] = useState(route?.integrationId ?? api.integrations[0]?.id ?? "");
  const [authorization, setAuthorization] = useState<"NONE" | "JWT" | "CUSTOM">((route?.authorizationType as "NONE" | "JWT" | "CUSTOM") ?? "NONE");
  const [authorizerId, setAuthorizerId] = useState(route?.authorizerId ?? "");
  const [scopes, setScopes] = useState(route?.scopes.join(", ") ?? "");
  const fitting = api.authorizers.filter((a) => (authorization === "JWT" ? a.type === "JWT" : a.type === "REQUEST"));
  const integrationLabel = (i: THttpIntegration) => `${INTEGRATION_LABELS[i.type] ?? i.type}: ${i.functionName ?? i.uri ?? i.id}`;
  return (
    <FormDialog
      title={route ? `Edit route ${route.key}` : "Create route"}
      description={api.name}
      submitLabel={route ? "Save" : "Create route"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const key = isDefault ? "$default" : `${method} ${path.trim()}`;
        f.save(
          routeSchema,
          { apiId: api.id, id: route?.id, key, integrationId: integrationId || null, authorizationType: authorization, authorizerId: authorization === "NONE" ? null : authorizerId || fitting[0]?.id || null, scopes: authorization === "JWT" ? listOf(scopes) : [] },
          { toast: () => `Route ${key} saved`, then: onClose },
        );
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the route" />
      <Toggle checked={isDefault} onChange={setIsDefault} label="$default route" hint="Takes every request that no other route matches" />
      {isDefault ? null : (
        <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
          <Field>
            <FieldLabel>Method</FieldLabel>
            <ConsoleSelect label="Method" value={method} onChange={setMethod} options={ROUTE_METHODS.map((m) => ({ value: m, label: m }))} />
          </Field>
          <TextField id="route-path" label="Path" value={path} onChange={setPath} issue={f.issues.key} placeholder="/items/{id}" hint="{name} takes one segment; {name+} at the end takes the rest." mono />
        </div>
      )}
      <Field data-invalid={Boolean(f.issues.integrationId)}>
        <FieldLabel>Integration</FieldLabel>
        {api.integrations.length ? (
          <ConsoleSelect label="Integration" value={integrationId} onChange={setIntegrationId} options={[...api.integrations.map((i) => ({ value: i.id, label: integrationLabel(i) })), { value: "", label: "None (answers 404)" }]} />
        ) : (
          <p className="text-sm">The API has no integration yet: create one first, or save the route without one.</p>
        )}
        <FieldError errors={err(f.issues.integrationId)} />
      </Field>
      <Field>
        <FieldLabel>Authorization</FieldLabel>
        <RadioRow
          label="Authorization"
          value={authorization}
          onChange={(v) => {
            setAuthorization(v);
            setAuthorizerId("");
          }}
          options={[
            { value: "NONE", label: "None", hint: "Anyone may call it" },
            { value: "JWT", label: "JWT", hint: "A token from an identity provider" },
            { value: "CUSTOM", label: "Lambda", hint: "A function decides" },
          ]}
        />
      </Field>
      {authorization === "NONE" ? null : (
        <Field data-invalid={Boolean(f.issues.authorizerId)}>
          <FieldLabel>Authorizer</FieldLabel>
          {fitting.length ? (
            <ConsoleSelect label="Authorizer" value={authorizerId || fitting[0].id} onChange={setAuthorizerId} options={fitting.map((a: THttpAuthorizer) => ({ value: a.id, label: a.name }))} />
          ) : (
            <p className="text-sm">The API has no {authorization === "JWT" ? "JWT" : "Lambda"} authorizer yet: create one under Authorizers first.</p>
          )}
          <FieldError errors={err(f.issues.authorizerId)} />
        </Field>
      )}
      {authorization === "JWT" ? <TextField id="route-scopes" label="Scopes (optional)" value={scopes} onChange={setScopes} issue={f.issues.scopes} hint="The token needs one of them, or the call gets 403." mono /> : null}
    </FormDialog>
  );
}

export function IntegrationDialog({ api, integration, onClose }: { api: THttpApi; integration: THttpIntegration | null; onClose: () => void }) {
  const f = useDialogSave(usePutIntegration(), "API Gateway refused the integration");
  const [type, setType] = useState<"lambda" | "http">(integration?.type === "HTTP_PROXY" ? "http" : "lambda");
  const [functionName, setFunctionName] = useState(integration?.functionName ?? "");
  const [payload, setPayload] = useState<(typeof PAYLOAD_VERSIONS)[number]>((integration?.payloadVersion as (typeof PAYLOAD_VERSIONS)[number]) ?? "2.0");
  const [url, setUrl] = useState(integration?.type === "HTTP_PROXY" ? (integration.uri ?? "") : "");
  const [method, setMethod] = useState<(typeof ROUTE_METHODS)[number]>((integration?.method as (typeof ROUTE_METHODS)[number]) ?? "ANY");
  const [timeout, setTimeoutMs] = useState(String(integration?.timeoutMs ?? 30_000));
  const functions = useFunctions().data?.functions ?? [];
  const fn = functionName || functions[0]?.name || "";
  return (
    <FormDialog
      title={integration ? "Edit integration" : "Create integration"}
      description={`What ${api.name}'s routes call.`}
      submitLabel={integration ? "Save" : "Create integration"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(
          integrationSchema,
          type === "lambda" ? { type, apiId: api.id, id: integration?.id, functionName: fn, payloadVersion: payload, timeoutMs: numberOf(timeout) } : { type, apiId: api.id, id: integration?.id, url, method, timeoutMs: numberOf(timeout) },
          { toast: () => "Integration saved", then: onClose },
        );
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the integration" />
      <Field>
        <FieldLabel>Type</FieldLabel>
        <RadioRow
          label="Integration type"
          value={type}
          onChange={setType}
          options={[
            { value: "lambda", label: "Lambda function", hint: "Calls it with the whole request" },
            { value: "http", label: "HTTP URL", hint: "Passes the request on" },
          ]}
        />
      </Field>
      {type === "lambda" ? (
        <>
          <FunctionSelect value={fn} onChange={setFunctionName} issue={f.issues.functionName} />
          <Field>
            <FieldLabel>Payload format</FieldLabel>
            <ConsoleSelect label="Payload format" value={payload} onChange={setPayload} options={[{ value: "2.0", label: "2.0 (routeKey, rawPath, a simpler answer)" }, { value: "1.0", label: "1.0 (as REST APIs send it)" }]} />
          </Field>
          <FieldDescription>The function must also let API Gateway call it: the API&apos;s page offers to add that permission.</FieldDescription>
        </>
      ) : (
        <>
          <TextField id="integration-url" label="URL" value={url} onChange={setUrl} issue={f.issues.url} placeholder="https://example.com/orders" mono />
          <Field>
            <FieldLabel>Method</FieldLabel>
            <ConsoleSelect label="Method" value={method} onChange={setMethod} options={ROUTE_METHODS.map((m) => ({ value: m, label: m === "ANY" ? "ANY (the request's own)" : m }))} />
          </Field>
          <ConsoleAlert type="warning">The emulator fetches only URLs on itself. For any other URL it answers 307 and sends the caller there; AWS would fetch it and pass the answer on.</ConsoleAlert>
        </>
      )}
      <TextField id="integration-timeout" label="Timeout (ms)" value={timeout} onChange={setTimeoutMs} issue={f.issues.timeoutMs} numeric hint="50 to 30,000. Past it the caller gets 503." />
    </FormDialog>
  );
}

export function AuthorizerDialog({ api, authorizer, onClose }: { api: THttpApi; authorizer: THttpAuthorizer | null; onClose: () => void }) {
  const f = useDialogSave(usePutAuthorizer(), "API Gateway refused the authorizer");
  const [type, setType] = useState<"jwt" | "lambda">(authorizer?.type === "REQUEST" ? "lambda" : "jwt");
  const [name, setName] = useState(authorizer?.name ?? "");
  const [source, setSource] = useState(authorizer?.identitySource.join(", ") ?? "$request.header.Authorization");
  const [issuer, setIssuer] = useState(authorizer?.issuer ?? "");
  const [audience, setAudience] = useState(authorizer?.audience.join(", ") ?? "");
  const [functionName, setFunctionName] = useState(authorizer?.functionName ?? "");
  const [simple, setSimple] = useState(authorizer?.simpleResponses ?? true);
  const [ttl, setTtl] = useState(String(authorizer?.ttl ?? 0));
  const functions = useFunctions().data?.functions ?? [];
  const fn = functionName || functions[0]?.name || "";
  return (
    <FormDialog
      title={authorizer ? `Edit authorizer ${authorizer.name}` : "Create authorizer"}
      description="Decides who may call the routes it is attached to."
      submitLabel={authorizer ? "Save" : "Create authorizer"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const base = { apiId: api.id, id: authorizer?.id, name, identitySource: listOf(source) };
        f.save(authorizerSchema, type === "jwt" ? { ...base, type, issuer, audience: listOf(audience) } : { ...base, type, functionName: fn, simpleResponses: simple, ttl: numberOf(ttl) }, { toast: () => `Authorizer ${name} saved`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the authorizer" />
      {authorizer ? null : (
        <Field>
          <FieldLabel>Type</FieldLabel>
          <RadioRow
            label="Authorizer type"
            value={type}
            onChange={setType}
            options={[
              { value: "jwt", label: "JWT", hint: "Checks a token from Cognito or another provider" },
              { value: "lambda", label: "Lambda", hint: "A function decides" },
            ]}
          />
        </Field>
      )}
      <TextField id="authorizer-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      <TextField id="authorizer-source" label="Identity source" value={source} onChange={setSource} issue={f.issues.identitySource ?? f.issues["identitySource.0"]} hint="Where the token is. Without it the call gets 401 before anything runs." mono />
      {type === "jwt" ? (
        <>
          <TextField id="authorizer-issuer" label="Issuer" value={issuer} onChange={setIssuer} issue={f.issues.issuer} placeholder="https://cognito-idp.us-east-1.amazonaws.com/us-east-1_AbC123" hint="It must serve /.well-known/openid-configuration. For a user pool on the emulator, AWS's form works." mono />
          <TextField id="authorizer-audience" label="Audience" value={audience} onChange={setAudience} issue={f.issues.audience} hint="Client IDs, comma-separated: the token's aud (or client_id) must be one." mono />
          <ConsoleAlert type="warning">The emulator checks the token&apos;s issuer, audience, expiry and scopes, but not its signature: a forged token with the right claims passes here.</ConsoleAlert>
        </>
      ) : (
        <>
          <FunctionSelect value={fn} onChange={setFunctionName} issue={f.issues.functionName} />
          <Toggle checked={simple} onChange={setSimple} label="Simple answers" hint={'The function returns {"isAuthorized": true} instead of an IAM policy'} />
          <TextField id="authorizer-ttl" label="Cache answers for (seconds)" value={ttl} onChange={setTtl} issue={f.issues.ttl} numeric hint="0 calls the function on every request." />
        </>
      )}
    </FormDialog>
  );
}

type TRouteSetting = { routeKey: string; rate: string; burst: string };

/** "name=value" per line → stage variables. */
const variablesOf = (text: string) =>
  Object.fromEntries(
    text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf("=");
        return i < 0 ? [l, ""] : [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      }),
  );

export function StageDialog({ api, stage, onClose }: { api: THttpApi; stage: THttpStage | null; onClose: () => void }) {
  const f = useDialogSave(usePutHttpStage(), "API Gateway refused the stage");
  const [name, setName] = useState(stage?.name ?? (api.stages.some((s) => s.name === "$default") ? "" : "$default"));
  const [autoDeploy, setAutoDeploy] = useState(stage?.autoDeploy ?? true);
  const [throttled, setThrottled] = useState(Boolean(stage?.throttle));
  const [rate, setRate] = useState(String(stage?.throttle?.rate ?? 100));
  const [burst, setBurst] = useState(String(stage?.throttle?.burst ?? 50));
  const [routes, setRoutes] = useState<TRouteSetting[]>(stage?.routeSettings.map((r) => ({ routeKey: r.routeKey, rate: String(r.rate), burst: String(r.burst) })) ?? []);
  const [logs, setLogs] = useState(Boolean(stage?.accessLog));
  const [logGroup, setLogGroup] = useState(stage?.accessLog?.logGroup ?? `/apigateway/${api.name}/access`);
  const [format, setFormat] = useState(stage?.accessLog?.format ?? "$context.requestId $context.routeKey $context.status");
  const [variables, setVariables] = useState(Object.entries(stage?.variables ?? {}).map(([k, v]) => `${k}=${v}`).join("\n"));
  const unset = api.routes.filter((r) => !routes.some((s) => s.routeKey === r.key));
  return (
    <FormDialog
      title={stage ? `Edit stage ${stage.name}` : "Create stage"}
      description={api.name}
      submitLabel={stage ? "Save" : "Create stage"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(
          httpStageSchema,
          {
            apiId: api.id,
            create: !stage,
            name,
            autoDeploy,
            throttle: throttled ? { rate: numberOf(rate), burst: numberOf(burst) } : null,
            routeSettings: routes.map((r) => ({ routeKey: r.routeKey, rate: numberOf(r.rate), burst: numberOf(r.burst) })),
            accessLogGroup: logs ? logGroup : null,
            accessLogFormat: format,
            variables: variablesOf(variables),
          },
          { toast: () => `Stage ${name} saved`, then: onClose },
        );
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the stage" />
      {stage ? null : <TextField id="stage-name" label="Name" value={name} onChange={setName} issue={f.issues.name} hint="$default serves the API at its root URL; any other name adds /<name> to the URL." mono />}
      <Toggle checked={autoDeploy} onChange={setAutoDeploy} label="Auto deploy" hint="Every change goes live at once; without it, the stage serves its last deployment" />
      <Toggle checked={throttled} onChange={setThrottled} label="Throttle every route" hint="Past the rate, callers get 429 Too Many Requests; without it the account's limits apply" />
      {throttled ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="stage-rate" label="Rate (requests a second)" value={rate} onChange={setRate} issue={f.issues["throttle.rate"]} numeric />
          <TextField id="stage-burst" label="Burst" value={burst} onChange={setBurst} issue={f.issues["throttle.burst"]} numeric hint="How many may come at once." />
        </div>
      ) : null}
      <Field>
        <FieldLabel>Throttling per route</FieldLabel>
        <FieldDescription>A route&apos;s own limit replaces the stage&apos;s for that route.</FieldDescription>
        {routes.map((r, i) => (
          <div key={r.routeKey} className="grid grid-cols-[1fr_6rem_6rem_auto] items-end gap-2">
            <span className="self-center font-mono text-[13px] break-all">{r.routeKey}</span>
            <TextField id={`route-rate-${i}`} label="Rate" value={r.rate} onChange={(v) => setRoutes(routes.map((x, j) => (j === i ? { ...x, rate: v } : x)))} issue={f.issues[`routeSettings.${i}.rate`]} numeric />
            <TextField id={`route-burst-${i}`} label="Burst" value={r.burst} onChange={(v) => setRoutes(routes.map((x, j) => (j === i ? { ...x, burst: v } : x)))} issue={f.issues[`routeSettings.${i}.burst`]} numeric />
            <ConsoleButton type="button" variant="link" onClick={() => setRoutes(routes.filter((_, j) => j !== i))}>
              Remove
            </ConsoleButton>
          </div>
        ))}
        {unset.length ? (
          <div>
            <ConsoleButton type="button" onClick={() => setRoutes([...routes, { routeKey: unset[0].key, rate: "10", burst: "5" }])}>
              Add a limit for {unset[0].key}
            </ConsoleButton>
          </div>
        ) : null}
      </Field>
      <Toggle checked={logs} onChange={setLogs} label="Access logs" hint="One line per request in a CloudWatch Logs group" />
      {logs ? (
        <>
          <TextField id="stage-log-group" label="Log group" value={logGroup} onChange={setLogGroup} issue={f.issues.accessLogGroup} hint="Create it on the CloudWatch pages first." mono />
          <TextField id="stage-log-format" label="Format" value={format} onChange={setFormat} issue={f.issues.accessLogFormat} mono />
        </>
      ) : null}
      <Field data-invalid={Boolean(f.issues.variables ?? Object.keys(f.issues).find((k) => k.startsWith("variables.")))}>
        <FieldLabel htmlFor="stage-variables">Stage variables (optional)</FieldLabel>
        <Textarea id="stage-variables" rows={2} className="font-mono text-[13px]" value={variables} onChange={(e) => setVariables(e.target.value)} placeholder="env=prod" />
        <FieldDescription>One name=value per line. The function gets them in stageVariables.</FieldDescription>
        <FieldError errors={err(f.issues.variables ?? Object.entries(f.issues).find(([k]) => k.startsWith("variables."))?.[1])} />
      </Field>
    </FormDialog>
  );
}

export function DeployDialog({ id, kind, stages, onClose }: { id: string; kind: "http" | "rest"; stages: string[]; onClose: () => void }) {
  const f = useDialogSave(useDeploy(), "API Gateway refused the deployment");
  const [stage, setStage] = useState(stages[0] ?? "");
  const [newStage, setNewStage] = useState(kind === "rest" && !stages.length ? "dev" : "");
  const [description, setDescription] = useState("");
  const creating = kind === "rest" && (stage === "" || !stages.length);
  return (
    <FormDialog
      title="Deploy API"
      description={kind === "rest" ? "A REST API's changes reach callers only when deployed to a stage." : "The stage serves this deployment until the next one."}
      submitLabel="Deploy"
      pending={f.pending}
      blocked={kind === "http" && !stages.length}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(deploySchema, { id, kind, stage: creating ? newStage : stage, description }, { toast: (r) => `Deployed (${r.id})`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the deployment" />
      {stages.length ? (
        <Field>
          <FieldLabel>Stage</FieldLabel>
          <ConsoleSelect label="Stage" value={stage} onChange={setStage} options={[...stages.map((s) => ({ value: s, label: s })), ...(kind === "rest" ? [{ value: "", label: "A new stage" }] : [])]} />
        </Field>
      ) : kind === "http" ? (
        <p>The API has no stage to deploy to: create one first.</p>
      ) : null}
      {creating ? <TextField id="deploy-stage" label="New stage name" value={newStage} onChange={setNewStage} issue={f.issues.stage} mono /> : null}
      <TextField id="deploy-description" label="Description (optional)" value={description} onChange={setDescription} issue={f.issues.description} />
    </FormDialog>
  );
}
