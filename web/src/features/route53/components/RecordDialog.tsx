"use client";

import { Controller, useWatch } from "react-hook-form";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import { useHealthChecks } from "../hooks/use-route53";
import { useRecordForm } from "../hooks/use-record-form";
import { EMULATOR_APPLIES, LOCATIONS, POLICY_LABELS, REGIONS } from "../lib/route53";
import { POLICIES, RECORD_TYPES } from "../schemas/route53-schemas";
import type { TRecord, TZoneDetails } from "../types";

const VALUE_HINTS: Record<string, string> = {
  A: "IPv4 addresses, one a line, such as 192.0.2.1",
  AAAA: "IPv6 addresses, one a line, such as 2001:db8::1",
  CNAME: "One name, such as www.example.com. Not at the zone's own name.",
  MX: "Priority and mail server, one a line, such as 10 mail.example.com",
  TXT: 'Quoted text, one a line, such as "v=spf1 -all"',
  NS: "Name servers, one a line",
  SRV: "Priority, weight, port and host, such as 10 5 5060 sip.example.com",
  CAA: 'Flags, tag and value, such as 0 issue "amazon.com"',
  PTR: "One name, such as host.example.com",
};

const POLICY_HINTS: Record<string, string> = {
  simple: "One record set: every query gets all its values.",
  weighted: "Several records share the queries in proportion to their weights.",
  failover: "The primary while it is healthy, else the secondary.",
  latency: "The record in the Region with the lowest latency for the viewer.",
  geolocation: "The record for the viewer's country, else continent, else the default.",
  multivalue: "Up to eight healthy records, each with its own health check.",
};

const Err = ({ message }: { message?: string }) => <FieldError errors={message ? [{ message }] : []} />;

export function RecordDialog({ zone, record, onClose }: { zone: TZoneDetails; record: TRecord | null; onClose: () => void }) {
  const { form, submit, errors, problem, pending } = useRecordForm(zone.id, zone.name, record, onClose);
  const checks = useHealthChecks(false);
  const [type, useAlias, policy] = useWatch({ control: form.control, name: ["type", "useAlias", "policy"] });
  const targets = zone.aliasTargets.filter((t) => t.kind === "record" || type === "A" || type === "AAAA");
  const current = record?.alias && !targets.some((t) => t.dnsName === record.alias?.dnsName && t.zoneId === record.alias.zoneId) ? [{ value: `${record.alias.dnsName} ${record.alias.zoneId}`, label: record.alias.dnsName }] : [];
  const targetOptions = [{ value: "", label: "Choose a target" }, ...current, ...targets.map((t) => ({ value: `${t.dnsName} ${t.zoneId}`, label: `${t.kind === "distribution" ? "CloudFront" : t.kind === "load-balancer" ? "Load balancer" : "Record"}: ${t.label}` }))];
  const checkOptions = [{ value: "", label: "None" }, ...(checks.data?.healthChecks ?? []).map((h) => ({ value: h.id, label: h.name ? `${h.name} (${h.target})` : h.target }))];
  const err = (name: string) => errors[name]?.message;
  return (
    <FormDialog title={record ? "Edit record" : "Create record"} description={zone.name} submitLabel={record ? "Save changes" : "Create record"} pending={pending} onSubmit={submit} onClose={onClose}>
      <Field data-invalid={Boolean(err("name"))}>
        <FieldLabel htmlFor="record-name">Record name</FieldLabel>
        <Input id="record-name" autoComplete="off" spellCheck={false} aria-invalid={Boolean(err("name"))} {...form.register("name")} />
        <FieldDescription>The full name, ending in {zone.name}. A leading * matches any one name in its place.</FieldDescription>
        <Err message={err("name")} />
      </Field>
      <Field data-invalid={Boolean(err("type"))}>
        <FieldLabel>Record type</FieldLabel>
        <Controller control={form.control} name="type" render={({ field }) => <ConsoleSelect label="Record type" value={field.value} onChange={field.onChange} options={RECORD_TYPES.map((t) => ({ value: t, label: t }))} />} />
        <Err message={err("type")} />
      </Field>
      <Field orientation="horizontal">
        <Controller control={form.control} name="useAlias" render={({ field }) => <Switch id="record-alias" checked={field.value} onCheckedChange={field.onChange} />} />
        <FieldLabel htmlFor="record-alias">
          <span className="flex flex-col">
            <span className="font-bold">Alias</span>
            <span className="text-xs font-normal text-counter">Points at an AWS resource or another record; works at the zone&apos;s own name, and queries to AWS resources cost nothing.</span>
          </span>
        </FieldLabel>
      </Field>
      {useAlias ? (
        <>
          <Field data-invalid={Boolean(err("alias"))}>
            <FieldLabel>Route traffic to</FieldLabel>
            <Controller control={form.control} name="aliasTarget" render={({ field }) => <ConsoleSelect label="Alias target" value={field.value} onChange={field.onChange} options={targetOptions} />} />
            <FieldDescription>{type === "A" || type === "AAAA" ? "CloudFront distributions, load balancers and this zone's records." : "This zone's records."}</FieldDescription>
            <Err message={err("alias")} />
          </Field>
          <Field orientation="horizontal">
            <Controller control={form.control} name="evaluateHealth" render={({ field }) => <Switch id="record-evaluate" checked={field.value} onCheckedChange={field.onChange} />} />
            <FieldLabel htmlFor="record-evaluate">Evaluate target health</FieldLabel>
          </Field>
        </>
      ) : (
        <>
          <Field data-invalid={Boolean(err("values"))}>
            <FieldLabel htmlFor="record-values">Value</FieldLabel>
            <Textarea id="record-values" spellCheck={false} className="h-20 resize-y rounded-lg border-control font-mono text-[13px] leading-5" aria-invalid={Boolean(err("values"))} {...form.register("values")} />
            <FieldDescription>{VALUE_HINTS[type]}</FieldDescription>
            <Err message={err("values")} />
          </Field>
          <Field data-invalid={Boolean(err("ttl"))}>
            <FieldLabel htmlFor="record-ttl">TTL (seconds)</FieldLabel>
            <Input id="record-ttl" inputMode="numeric" autoComplete="off" aria-invalid={Boolean(err("ttl"))} {...form.register("ttl")} />
            <FieldDescription>How long resolvers keep the answer. Short while you change things, longer once settled.</FieldDescription>
            <Err message={err("ttl")} />
          </Field>
        </>
      )}
      <Field>
        <FieldLabel>Routing policy</FieldLabel>
        <Controller control={form.control} name="policy" render={({ field }) => <ConsoleSelect label="Routing policy" value={field.value} onChange={field.onChange} options={POLICIES.map((p) => ({ value: p, label: POLICY_LABELS[p] }))} />} />
        <FieldDescription>
          {POLICY_HINTS[policy]}
          {EMULATOR_APPLIES[policy] ? "" : " The emulator stores it but answers as if simple; the record test shows AWS's answer."}
        </FieldDescription>
      </Field>
      {policy !== "simple" ? (
        <Field data-invalid={Boolean(err("setId"))}>
          <FieldLabel htmlFor="record-set-id">Record ID</FieldLabel>
          <Input id="record-set-id" autoComplete="off" spellCheck={false} placeholder="eu-primary" aria-invalid={Boolean(err("setId"))} {...form.register("setId")} />
          <FieldDescription>Tells apart records with the same name and type.</FieldDescription>
          <Err message={err("setId")} />
        </Field>
      ) : null}
      {policy === "weighted" ? (
        <Field data-invalid={Boolean(err("weight"))}>
          <FieldLabel htmlFor="record-weight">Weight</FieldLabel>
          <Input id="record-weight" inputMode="numeric" autoComplete="off" placeholder="10" aria-invalid={Boolean(err("weight"))} {...form.register("weight")} />
          <FieldDescription>0 to 255. A record gets its weight divided by the total. 0 takes no traffic unless all are 0.</FieldDescription>
          <Err message={err("weight")} />
        </Field>
      ) : null}
      {policy === "latency" ? (
        <Field data-invalid={Boolean(err("region"))}>
          <FieldLabel>Region</FieldLabel>
          <Controller control={form.control} name="region" render={({ field }) => <ConsoleSelect label="Region" value={field.value} onChange={field.onChange} options={[{ value: "", label: "Choose a Region" }, ...REGIONS.map((r) => ({ value: r, label: r }))]} />} />
          <Err message={err("region")} />
        </Field>
      ) : null}
      {policy === "failover" ? (
        <Field data-invalid={Boolean(err("failover"))}>
          <FieldLabel>Failover record type</FieldLabel>
          <Controller
            control={form.control}
            name="failover"
            render={({ field }) => (
              <ConsoleSelect
                label="Failover record type"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: "", label: "Choose primary or secondary" },
                  { value: "PRIMARY", label: "Primary" },
                  { value: "SECONDARY", label: "Secondary" },
                ]}
              />
            )}
          />
          <FieldDescription>The primary needs a health check, or Route 53 treats it as always healthy.</FieldDescription>
          <Err message={err("failover")} />
        </Field>
      ) : null}
      {policy === "geolocation" ? (
        <Field data-invalid={Boolean(err("location"))}>
          <FieldLabel>Location</FieldLabel>
          <Controller control={form.control} name="location" render={({ field }) => <ConsoleSelect label="Location" value={field.value} onChange={field.onChange} options={[{ value: "", label: "Choose a location" }, ...LOCATIONS]} />} />
          <FieldDescription>Without a default record, viewers from other places get no answer.</FieldDescription>
          <Err message={err("location")} />
        </Field>
      ) : null}
      <Field>
        <FieldLabel>Health check</FieldLabel>
        <Controller control={form.control} name="healthCheckId" render={({ field }) => <ConsoleSelect label="Health check" value={field.value} onChange={field.onChange} options={checkOptions} />} />
        <FieldDescription>Route 53 leaves the record out of answers while its check is unhealthy.</FieldDescription>
      </Field>
      {problem ? (
        <ConsoleAlert type="error" title="Route 53 refused the change">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
