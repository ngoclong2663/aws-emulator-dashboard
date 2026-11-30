"use client";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { share } from "../lib/rule-text";
import type { TActionForm } from "../lib/action-form";
import { CONTENT_TYPES } from "../schemas/elb-schemas";
import type { TTargetGroup } from "../types";

type ActionFieldsProps = {
  value: TActionForm;
  onChange: (value: TActionForm) => void;
  /** The VPC's target groups. Those that can't be used here are left out. */
  groups: TTargetGroup[];
  /** "network": forwards to one group, nothing else. */
  type: string;
  loadBalancerArn?: string;
  error?: string | null;
};

/** AWS lets a group serve one load balancer, over a protocol that fits the listener. */
export const usableGroups = (groups: TTargetGroup[], type: string, loadBalancerArn?: string) =>
  groups.filter(
    (g) =>
      (type === "network" ? g.protocol === "TCP" : g.protocol === "HTTP" || g.protocol === "HTTPS") &&
      g.loadBalancerArns.every((arn) => arn === loadBalancerArn),
  );

const PROTOCOLS = [
  { value: "#{protocol}", label: "Unchanged" },
  { value: "HTTPS", label: "HTTPS" },
  { value: "HTTP", label: "HTTP" },
];

function ForwardFields({ value, onChange, groups, type, loadBalancerArn }: ActionFieldsProps) {
  const usable = usableGroups(groups, type, loadBalancerArn);
  const set = (index: number, patch: Partial<TActionForm["groups"][number]>) =>
    onChange({ ...value, groups: value.groups.map((g, i) => (i === index ? { ...g, ...patch } : g)) });
  if (usable.length === 0) {
    return (
      <FieldDescription>
        No target group can be used here. It must be in the same VPC, use {type === "network" ? "TCP" : "HTTP or HTTPS"}, and serve no other load balancer.
      </FieldDescription>
    );
  }
  const weights = value.groups.map((g) => ({ weight: Number(g.weight) || 0 }));
  const several = value.groups.length > 1;
  return (
    <div className="flex flex-col items-start gap-2">
      {value.groups.map((g, i) => (
        <div key={i} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <ConsoleSelect
            label={several ? `Target group ${i + 1}` : "Target group"}
            value={g.arn}
            options={[{ value: "", label: "Choose a target group" }, ...usable.map((o) => ({ value: o.arn, label: `${o.name} (${o.protocol}:${o.port ?? ""})` }))]}
            onChange={(arn) => set(i, { arn })}
          />
          {several ? (
            <span className="flex items-center gap-2">
              <Input aria-label={`Weight of target group ${i + 1}`} type="number" min={0} max={999} className="w-20" value={g.weight} onChange={(e) => set(i, { weight: e.target.value })} />
              <span className="num w-10 text-counter">{share(weights[i].weight, weights)}</span>
            </span>
          ) : null}
          {several ? (
            <ConsoleButton type="button" aria-label={`Remove target group ${i + 1}`} onClick={() => onChange({ ...value, groups: value.groups.filter((_, n) => n !== i) })}>
              Remove
            </ConsoleButton>
          ) : null}
        </div>
      ))}
      {type !== "network" && value.groups.length < Math.min(5, usable.length) ? (
        <ConsoleButton type="button" onClick={() => onChange({ ...value, groups: [...value.groups, { arn: "", weight: "1" }] })}>
          Add target group
        </ConsoleButton>
      ) : null}
    </div>
  );
}

function FixedFields({ value, onChange }: ActionFieldsProps) {
  const set = (patch: Partial<TActionForm["fixed"]>) => onChange({ ...value, fixed: { ...value.fixed, ...patch } });
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="action-code">Status code</FieldLabel>
          <Input id="action-code" autoComplete="off" inputMode="numeric" value={value.fixed.statusCode} onChange={(e) => set({ statusCode: e.target.value })} />
          <FieldDescription>2xx, 4xx or 5xx.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel>Content type</FieldLabel>
          <ConsoleSelect label="Content type" value={value.fixed.contentType} options={CONTENT_TYPES.map((v) => ({ value: v as string, label: v }))} onChange={(contentType) => set({ contentType })} />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="action-body">
          Body <span className="font-normal text-counter">- optional</span>
        </FieldLabel>
        <Textarea id="action-body" rows={3} spellCheck={false} className="border-control font-mono text-[13px]" value={value.fixed.body} onChange={(e) => set({ body: e.target.value })} />
      </Field>
    </>
  );
}

function RedirectFields({ value, onChange }: ActionFieldsProps) {
  const r = value.redirect;
  const set = (patch: Partial<TActionForm["redirect"]>) => onChange({ ...value, redirect: { ...r, ...patch } });
  const text = (id: string, label: string, key: "host" | "port" | "path", example: string) => (
    <Field>
      <FieldLabel htmlFor={id}>
        {label} <span className="font-normal text-counter">- empty: unchanged</span>
      </FieldLabel>
      <Input id={id} autoComplete="off" spellCheck={false} placeholder={example} value={r[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  );
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>Protocol</FieldLabel>
          <ConsoleSelect label="Redirect protocol" value={r.protocol} options={PROTOCOLS} onChange={(protocol) => set({ protocol })} />
        </Field>
        {text("redirect-port", "Port", "port", "443")}
        {text("redirect-host", "Host", "host", "www.my-app.test")}
        {text("redirect-path", "Path", "path", "/new")}
      </div>
      <label className="flex w-fit items-center gap-2">
        <input type="checkbox" className="size-4 accent-primary" checked={r.keepQuery} onChange={(e) => set({ keepQuery: e.target.checked })} />
        Keep the query string
      </label>
      {r.keepQuery ? null : (
        <Field>
          <FieldLabel htmlFor="redirect-query">Query</FieldLabel>
          <Input id="redirect-query" autoComplete="off" spellCheck={false} value={r.query} onChange={(e) => set({ query: e.target.value })} />
        </Field>
      )}
      <RadioRow
        label="Redirect status"
        value={r.statusCode}
        onChange={(statusCode) => set({ statusCode })}
        options={[
          { value: "301", label: "301", hint: "Permanent" },
          { value: "302", label: "302", hint: "Temporary" },
        ]}
      />
    </>
  );
}

/** What a listener (or a rule) does with a request. */
export function ActionFields(props: ActionFieldsProps) {
  const { value, onChange, type, error } = props;
  return (
    <div className="flex flex-col gap-4">
      {type === "network" ? null : (
        <RadioRow
          label="Action"
          value={value.type}
          onChange={(next) => onChange({ ...value, type: next })}
          options={[
            { value: "forward", label: "Forward", hint: "502 or 503 in the emulator" },
            { value: "fixed-response", label: "Fixed response", hint: "Really answers" },
            { value: "redirect", label: "Redirect", hint: "Really answers" },
          ]}
        />
      )}
      {type === "network" || value.type === "forward" ? <ForwardFields {...props} /> : value.type === "fixed-response" ? <FixedFields {...props} /> : <RedirectFields {...props} />}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
