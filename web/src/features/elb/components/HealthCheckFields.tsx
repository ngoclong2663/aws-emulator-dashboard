"use client";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import type { THealthCheck } from "../types";

export type THealthForm = { checkProtocol: string; path: string; matcher: string; interval: string; timeout: string; healthyThreshold: string; unhealthyThreshold: string };
export const EMPTY_HEALTH: THealthForm = { checkProtocol: "HTTP", path: "/", matcher: "200", interval: "30", timeout: "5", healthyThreshold: "5", unhealthyThreshold: "2" };

export const toHealthForm = (h: THealthCheck): THealthForm => ({
  checkProtocol: h.protocol,
  path: h.path ?? "/",
  matcher: h.matcher ?? "200",
  interval: String(h.interval),
  timeout: String(h.timeout),
  healthyThreshold: String(h.healthyThreshold),
  unhealthyThreshold: String(h.unhealthyThreshold),
});

const number = (text: string) => (text.trim() === "" ? NaN : Number(text));
export const toHealthBody = (f: THealthForm) => ({
  checkProtocol: f.checkProtocol,
  // A TCP check has neither, but hidden values must not fail the form.
  path: f.checkProtocol === "TCP" ? "/" : f.path.trim(),
  matcher: f.checkProtocol === "TCP" ? "200" : f.matcher.trim(),
  interval: number(f.interval),
  timeout: number(f.timeout),
  healthyThreshold: number(f.healthyThreshold),
  unhealthyThreshold: number(f.unhealthyThreshold),
});

type HealthCheckFieldsProps = { value: THealthForm; onChange: (value: THealthForm, changed: (keyof THealthForm)[]) => void; groupProtocol: string; errors: Partial<Record<string, string>> };

export function HealthCheckFields({ value, onChange, groupProtocol, errors }: HealthCheckFieldsProps) {
  const set = (patch: Partial<THealthForm>) => onChange({ ...value, ...patch }, Object.keys(patch) as (keyof THealthForm)[]);
  const tcp = value.checkProtocol === "TCP";
  const text = (key: keyof THealthForm, label: string, hint: string | null, type: "text" | "number" = "number") => (
    <Field data-invalid={Boolean(errors[key])}>
      <FieldLabel htmlFor={`check-${key}`}>{label}</FieldLabel>
      <Input id={`check-${key}`} type={type} autoComplete="off" spellCheck={false} value={value[key]} onChange={(e) => set({ [key]: e.target.value })} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      {errors[key] ? <FieldError>{errors[key]}</FieldError> : null}
    </Field>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field data-invalid={Boolean(errors.checkProtocol)}>
        <FieldLabel>Health check protocol</FieldLabel>
        <ConsoleSelect
          label="Health check protocol"
          value={value.checkProtocol}
          options={["HTTP", "HTTPS", ...(groupProtocol === "TCP" ? ["TCP"] : [])].map((v) => ({ value: v, label: v }))}
          onChange={(checkProtocol) => set({ checkProtocol })}
        />
        {errors.checkProtocol ? <FieldError>{errors.checkProtocol}</FieldError> : null}
      </Field>
      {tcp ? <div className="hidden sm:block" /> : text("path", "Path", null, "text")}
      {tcp ? null : text("matcher", "Success codes", "Such as 200 or 200-299,301.", "text")}
      {tcp ? null : <div className="hidden sm:block" />}
      {text("interval", "Interval (seconds)", "5–300")}
      {text("timeout", "Timeout (seconds)", "2–120, shorter than the interval")}
      {text("healthyThreshold", "Healthy after (successes)", "2–10")}
      {text("unhealthyThreshold", "Unhealthy after (failures)", "2–10")}
    </div>
  );
}
