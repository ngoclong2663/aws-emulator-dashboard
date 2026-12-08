"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { CopyText } from "@/components/console/CopyText";
import { FormDialog } from "@/components/console/FormDialog";
import { ListPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { errorMessage } from "@/lib/form-errors";

import { fetchKeyValue } from "../api/apigateway-api";
import { useApis, useDeleteKey, useDeletePlan, useKeys, usePlans, usePutKey, usePutPlan, useRestApi, useUsage } from "../hooks/use-apigateway";
import { useDialogSave } from "../hooks/use-dialog-save";
import { throttleText } from "../lib/apigateway";
import { numberOf } from "../lib/form";
import { keySchema, QUOTA_PERIODS, usagePlanSchema } from "../schemas/apigateway-schemas";
import type { TApiKey, TUsagePlan } from "../types";
import { ApiLink, err, GatewayNotice, mono, none, Refused, ROOT, stamp, TextField } from "./parts";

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

function KeyDialog({ apiKey, onClose }: { apiKey: TApiKey | null; onClose: () => void }) {
  const f = useDialogSave(usePutKey(), "API Gateway refused the key");
  const [name, setName] = useState(apiKey?.name ?? "");
  const [description, setDescription] = useState(apiKey?.description ?? "");
  const [enabled, setEnabled] = useState(apiKey?.enabled ?? true);
  return (
    <FormDialog
      title={apiKey ? `Edit API key ${apiKey.name}` : "Create API key"}
      description={apiKey ? undefined : "API Gateway makes the key's value. Callers send it in the x-api-key header."}
      submitLabel={apiKey ? "Save" : "Create key"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(keySchema, { id: apiKey?.id, name, description, enabled }, { toast: () => `Key ${name} saved`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the key" />
      <TextField id="key-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      <TextField id="key-description" label="Description (optional)" value={description} onChange={setDescription} issue={f.issues.description} />
      <Toggle checked={enabled} onChange={setEnabled} label="Enabled" hint="A disabled key gets 403 Forbidden" />
    </FormDialog>
  );
}

function KeyValue({ id, name }: { id: string; name: string }) {
  const [value, setValue] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (value) return <CopyText value={value} label={`value of ${name}`} />;
  return (
    <RowAction
      label={`Show the value of ${name}`}
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          setValue((await fetchKeyValue(id)).value);
        } catch (e) {
          toast.error(errorMessage(e, "API Gateway refused to show the key"));
        } finally {
          setPending(false);
        }
      }}
    >
      Show
    </RowAction>
  );
}

export function KeysScreen() {
  const query = useKeys();
  const remove = useDeleteKey();
  const [editing, setEditing] = useState<TApiKey | null | "new">(null);
  const [deleting, setDeleting] = useState<TApiKey | null>(null);
  const keys = query.data?.keys ?? [];
  return (
    <ListPage
      root={ROOT}
      title="API keys"
      count={query.data ? keys.length : undefined}
      description="A REST API method can require a key in the x-api-key header. A key works only in a usage plan for the method's stage, which also throttles it and counts its calls."
      notice={<GatewayNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setEditing("new")}>
          Create API key
        </ConsoleButton>
      }
    >
      <SimpleTable<TApiKey>
        rows={keys}
        keyOf={(k) => k.id}
        empty="No API keys."
        columns={[
          { header: "Name", cell: (k) => <span className="font-bold break-all">{k.name}</span> },
          { header: "ID", cell: (k) => mono(k.id) },
          { header: "Status", cell: (k) => <StatusIndicator type={k.enabled ? "success" : "stopped"}>{k.enabled ? "Enabled" : "Disabled"}</StatusIndicator> },
          { header: "Value", cell: (k) => <KeyValue id={k.id} name={k.name} /> },
          { header: "Usage plans", cell: (k) => (k.plans.length ? k.plans.map((p) => p.name).join(", ") : <span className="text-counter">None: refused everywhere</span>) },
          { header: "Created", cell: (k) => stamp(k.created) },
          {
            header: "Actions",
            cell: (k) => (
              <span className="flex gap-3">
                <RowAction label={`Edit key ${k.name}`} onClick={() => setEditing(k)}>
                  Edit
                </RowAction>
                <RowAction label={`Delete key ${k.name}`} onClick={() => setDeleting(k)}>
                  Delete
                </RowAction>
              </span>
            ),
          },
        ]}
      />
      {editing ? <KeyDialog apiKey={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete API key ${deleting?.name ?? ""}?`}
        description="Callers that send it get 403 Forbidden."
        confirmText={deleting?.name ?? ""}
        pending={remove.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(`Key ${deleting.name} deleted`);
              setDeleting(null);
            },
            onError: (e) => toast.error(errorMessage(e, "API Gateway refused to delete the key")),
          })
        }
      />
    </ListPage>
  );
}

type TStageRow = { apiId: string; stage: string };

/** Picks a REST API, then one of its stages. */
function StagePicker({ onAdd }: { onAdd: (row: TStageRow) => void }) {
  const rest = (useApis().data?.apis ?? []).filter((a) => a.kind === "rest");
  const [apiId, setApiId] = useState(rest[0]?.id ?? "");
  const chosen = apiId || rest[0]?.id || "";
  const stages = useRestApi(chosen).data?.stages ?? [];
  const [stage, setStage] = useState("");
  const pick = stage || stages[0]?.name || "";
  if (!rest.length) return <p className="text-sm">No REST APIs yet.</p>;
  return (
    <div className="grid items-end gap-2 sm:grid-cols-[1fr_10rem_auto]">
      <ConsoleSelect label="REST API" value={chosen} onChange={(v) => (setApiId(v), setStage(""))} options={rest.map((a) => ({ value: a.id, label: `${a.name} (${a.id})` }))} />
      {stages.length ? <ConsoleSelect label="Stage" value={pick} onChange={setStage} options={stages.map((s) => ({ value: s.name, label: s.name }))} /> : <span className="text-sm text-counter">No stages: deploy it first</span>}
      <ConsoleButton type="button" disabled={!pick} onClick={() => onAdd({ apiId: chosen, stage: pick })}>
        Add stage
      </ConsoleButton>
    </div>
  );
}

function PlanDialog({ plan, onClose }: { plan: TUsagePlan | null; onClose: () => void }) {
  const f = useDialogSave(usePutPlan(), "API Gateway refused the usage plan");
  const keys = useKeys().data?.keys ?? [];
  const [name, setName] = useState(plan?.name ?? "");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [throttled, setThrottled] = useState(Boolean(plan?.throttle) || !plan);
  const [rate, setRate] = useState(String(plan?.throttle?.rate ?? 10));
  const [burst, setBurst] = useState(String(plan?.throttle?.burst ?? 5));
  const [quota, setQuota] = useState(Boolean(plan?.quota));
  const [limit, setLimit] = useState(String(plan?.quota?.limit ?? 1000));
  const [period, setPeriod] = useState<(typeof QUOTA_PERIODS)[number]>((plan?.quota?.period as (typeof QUOTA_PERIODS)[number]) ?? "DAY");
  const [stages, setStages] = useState<TStageRow[]>(plan?.stages.map((s) => ({ apiId: s.apiId, stage: s.stage })) ?? []);
  const [keyIds, setKeyIds] = useState<string[]>(plan?.keys.map((k) => k.id) ?? []);
  return (
    <FormDialog
      title={plan ? `Edit usage plan ${plan.name}` : "Create usage plan"}
      description="Its throttle and quota apply to each of its keys, on the stages it covers."
      submitLabel={plan ? "Save" : "Create plan"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        f.save(
          usagePlanSchema,
          { id: plan?.id, name, description, throttle: throttled ? { rate: numberOf(rate), burst: numberOf(burst) } : null, quota: quota ? { limit: numberOf(limit), period } : null, stages, keyIds },
          { toast: () => `Usage plan ${name} saved`, then: onClose },
        );
      }}
    >
      <Refused problem={f.problem} title="API Gateway refused the usage plan" />
      <TextField id="plan-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      <TextField id="plan-description" label="Description (optional)" value={description} onChange={setDescription} issue={f.issues.description} />
      <Toggle checked={throttled} onChange={setThrottled} label="Throttle" hint="Requests a second per key; past it, 429 Too Many Requests" />
      {throttled ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="plan-rate" label="Rate (requests a second)" value={rate} onChange={setRate} issue={f.issues["throttle.rate"]} numeric />
          <TextField id="plan-burst" label="Burst" value={burst} onChange={setBurst} issue={f.issues["throttle.burst"]} numeric />
        </div>
      ) : null}
      <Toggle checked={quota} onChange={setQuota} label="Quota" hint="Calls per key per day, week or month; past it, 429 Limit Exceeded" />
      {quota ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="plan-limit" label="Calls" value={limit} onChange={setLimit} issue={f.issues["quota.limit"]} numeric />
          <Field>
            <FieldLabel>Per</FieldLabel>
            <ConsoleSelect label="Quota period" value={period} onChange={setPeriod} options={QUOTA_PERIODS.map((p) => ({ value: p, label: p.toLowerCase() }))} />
          </Field>
        </div>
      ) : null}
      <Field data-invalid={Boolean(f.issues.stages)}>
        <FieldLabel>Stages</FieldLabel>
        <FieldDescription>The REST API stages whose methods accept this plan&apos;s keys.</FieldDescription>
        {stages.map((s, i) => (
          <div key={`${s.apiId}:${s.stage}`} className="flex items-center justify-between gap-2">
            <span className="font-mono text-[13px] break-all">
              {s.apiId} / {s.stage}
            </span>
            <ConsoleButton type="button" variant="link" onClick={() => setStages(stages.filter((_, j) => j !== i))}>
              Remove
            </ConsoleButton>
          </div>
        ))}
        <StagePicker onAdd={(row) => !stages.some((s) => s.apiId === row.apiId && s.stage === row.stage) && setStages([...stages, row])} />
        <FieldError errors={err(f.issues.stages)} />
      </Field>
      <Field>
        <FieldLabel>Keys</FieldLabel>
        {keys.length ? (
          <div className="flex flex-col gap-2">
            {keys.map((k) => (
              <Toggle key={k.id} checked={keyIds.includes(k.id)} onChange={(on) => setKeyIds(on ? [...keyIds, k.id] : keyIds.filter((x) => x !== k.id))} label={k.name} hint={k.enabled ? undefined : "Disabled"} />
            ))}
          </div>
        ) : (
          <p className="text-sm">No API keys yet: create one on the API keys page.</p>
        )}
      </Field>
    </FormDialog>
  );
}

function UsageDialog({ plan, onClose }: { plan: TUsagePlan; onClose: () => void }) {
  const usage = useUsage(plan.id).data;
  const days = usage?.keys[0]?.days.map((d) => d.day) ?? [];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Usage of {plan.name}</DialogTitle>
        </DialogHeader>
        <p className="text-sm">
          Calls per key over the last seven days{plan.quota ? `, against a quota of ${plan.quota.limit.toLocaleString("en-US")} a ${plan.quota.period.toLowerCase()}` : ""}.
        </p>
        {usage ? (
          <SimpleTable<(typeof usage.keys)[number]>
            rows={usage.keys}
            keyOf={(k) => k.id}
            empty="The plan has no keys."
            columns={[{ header: "Key", cell: (k) => <span className="font-bold">{k.name}</span> }, ...days.map((d, i) => ({ header: d.slice(5), numeric: true, cell: (k: (typeof usage.keys)[number]) => k.days[i]?.used ?? 0 }))]}
          />
        ) : (
          <p>Loading…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function PlansScreen() {
  const query = usePlans();
  const remove = useDeletePlan();
  const [editing, setEditing] = useState<TUsagePlan | null | "new">(null);
  const [usage, setUsage] = useState<TUsagePlan | null>(null);
  const [deleting, setDeleting] = useState<TUsagePlan | null>(null);
  const plans = query.data?.plans ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Usage plans"
      count={query.data ? plans.length : undefined}
      description="A plan lets its API keys call the REST API stages it covers, each key throttled and counted against a quota."
      notice={<GatewayNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setEditing("new")}>
          Create usage plan
        </ConsoleButton>
      }
    >
      <SimpleTable<TUsagePlan>
        rows={plans}
        keyOf={(p) => p.id}
        empty="No usage plans."
        columns={[
          { header: "Name", cell: (p) => <span className="font-bold break-all">{p.name}</span> },
          { header: "Throttle", cell: (p) => (p.throttle ? throttleText(p.throttle) : "None") },
          { header: "Quota", cell: (p) => (p.quota ? `${p.quota.limit.toLocaleString("en-US")} a ${p.quota.period.toLowerCase()}` : "None") },
          {
            header: "Stages",
            cell: (p) =>
              p.stages.length ? (
                <span className="flex flex-col">
                  {p.stages.map((s) => (
                    <span key={`${s.apiId}:${s.stage}`}>
                      <ApiLink kind="rest" id={s.apiId} name={s.apiName ?? s.apiId} /> / {s.stage}
                    </span>
                  ))}
                </span>
              ) : (
                none
              ),
          },
          { header: "Keys", cell: (p) => (p.keys.length ? p.keys.map((k) => k.name).join(", ") : none) },
          {
            header: "Actions",
            cell: (p) => (
              <span className="flex gap-3">
                <RowAction label={`Usage of ${p.name}`} onClick={() => setUsage(p)}>
                  Usage
                </RowAction>
                <RowAction label={`Edit plan ${p.name}`} onClick={() => setEditing(p)}>
                  Edit
                </RowAction>
                <RowAction label={`Delete plan ${p.name}`} onClick={() => setDeleting(p)}>
                  Delete
                </RowAction>
              </span>
            ),
          },
        ]}
      />
      {editing ? <PlanDialog plan={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      {usage ? <UsageDialog plan={usage} onClose={() => setUsage(null)} /> : null}
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete usage plan ${deleting?.name ?? ""}?`}
        description="Its keys stop working on the stages it covered: callers get 403 Forbidden."
        confirmText={deleting?.name ?? ""}
        pending={remove.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(`Usage plan ${deleting.name} deleted`);
              setDeleting(null);
            },
            onError: (e) => toast.error(errorMessage(e, "API Gateway refused to delete the usage plan")),
          })
        }
      />
    </ListPage>
  );
}

