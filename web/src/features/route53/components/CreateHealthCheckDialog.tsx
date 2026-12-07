"use client";

import { Controller, useWatch } from "react-hook-form";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

import { useHealthCheckForm } from "../hooks/use-health-check-form";
import type { THealthCheck } from "../types";

const Err = ({ message }: { message?: string }) => <FieldError errors={message ? [{ message }] : []} />;

export function CreateHealthCheckDialog({ checks, onClose, onCreated }: { checks: THealthCheck[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { form, submit, errors, problem, pending } = useHealthCheckForm(onCreated);
  const [type, children] = useWatch({ control: form.control, name: ["type", "children"] });
  const calculated = type === "CALCULATED";
  const err = (name: string) => errors[name]?.message;
  const hostError = err("ip") ?? err("domain") ?? err("host");
  const leaves = checks.filter((h) => h.type !== "CALCULATED");
  return (
    <FormDialog title="Create health check" description="Route 53's checkers ask the endpoint from several Regions; it is healthy while more than 18% of them succeed." submitLabel="Create health check" pending={pending} onSubmit={submit} onClose={onClose}>
      <Field>
        <FieldLabel htmlFor="check-name">
          Name <span className="font-normal text-counter">- optional</span>
        </FieldLabel>
        <Input id="check-name" autoComplete="off" spellCheck={false} placeholder="web-primary" {...form.register("name")} />
        <FieldDescription>Saved as the Name tag.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>What to monitor</FieldLabel>
        <Controller
          control={form.control}
          name="type"
          render={({ field }) => (
            <ConsoleSelect
              label="Health check type"
              value={field.value}
              onChange={field.onChange}
              options={[
                { value: "HTTP", label: "Endpoint over HTTP" },
                { value: "HTTPS", label: "Endpoint over HTTPS" },
                { value: "TCP", label: "Endpoint over TCP" },
                { value: "CALCULATED", label: "Status of other health checks (calculated)" },
              ]}
            />
          )}
        />
      </Field>
      {calculated ? (
        <>
          <Field data-invalid={Boolean(err("children"))}>
            <FieldLabel>Health checks to watch</FieldLabel>
            {leaves.length ? (
              <Controller
                control={form.control}
                name="children"
                render={({ field }) => (
                  <ul className="flex flex-col gap-2">
                    {leaves.map((h) => (
                      <li key={h.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          id={`child-${h.id}`}
                          checked={field.value.includes(h.id)}
                          onCheckedChange={(on) => field.onChange(on ? [...field.value, h.id] : field.value.filter((x) => x !== h.id))}
                        />
                        <label htmlFor={`child-${h.id}`} className="break-all">
                          {h.name || h.id} <span className="text-counter">{h.target}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              />
            ) : (
              <p className="text-sm">No endpoint checks yet: create one first.</p>
            )}
            <Err message={err("children")} />
          </Field>
          <Field data-invalid={Boolean(err("healthThreshold"))}>
            <FieldLabel htmlFor="check-threshold">Healthy when at least</FieldLabel>
            <Input id="check-threshold" inputMode="numeric" autoComplete="off" placeholder={String(children.length || 1)} {...form.register("healthThreshold")} />
            <FieldDescription>Of the {children.length} chosen checks are healthy. Empty: all of them.</FieldDescription>
            <Err message={err("healthThreshold")} />
          </Field>
        </>
      ) : (
        <>
          <Field data-invalid={Boolean(hostError)}>
            <FieldLabel htmlFor="check-host">IP address or domain name</FieldLabel>
            <Input id="check-host" autoComplete="off" spellCheck={false} placeholder="192.0.2.10" aria-invalid={Boolean(hostError)} {...form.register("host")} />
            <FieldDescription>In the emulator, a distribution answers at 127.0.0.1 and its port.</FieldDescription>
            <Err message={hostError} />
          </Field>
          <Field data-invalid={Boolean(err("port"))}>
            <FieldLabel htmlFor="check-port">Port</FieldLabel>
            <Input id="check-port" inputMode="numeric" autoComplete="off" placeholder={type === "HTTPS" ? "443" : "80"} {...form.register("port")} />
            <Err message={err("port")} />
          </Field>
          {type !== "TCP" ? (
            <Field data-invalid={Boolean(err("path"))}>
              <FieldLabel htmlFor="check-path">Path</FieldLabel>
              <Input id="check-path" autoComplete="off" spellCheck={false} {...form.register("path")} />
              <FieldDescription>A status from 200 to 399 within 4 seconds counts as success.</FieldDescription>
              <Err message={err("path")} />
            </Field>
          ) : null}
          <Field>
            <FieldLabel>Request interval</FieldLabel>
            <Controller
              control={form.control}
              name="interval"
              render={({ field }) => (
                <ConsoleSelect
                  label="Request interval"
                  value={field.value}
                  onChange={field.onChange}
                  options={[
                    { value: "30", label: "Standard (30 seconds)" },
                    { value: "10", label: "Fast (10 seconds, costs more)" },
                  ]}
                />
              )}
            />
          </Field>
          <Field data-invalid={Boolean(err("failureThreshold"))}>
            <FieldLabel htmlFor="check-failures">Failure threshold</FieldLabel>
            <Input id="check-failures" inputMode="numeric" autoComplete="off" {...form.register("failureThreshold")} />
            <FieldDescription>Checks in a row that must fail, or succeed, before the status changes: 1 to 10.</FieldDescription>
            <Err message={err("failureThreshold")} />
          </Field>
        </>
      )}
      <Field orientation="horizontal">
        <Controller control={form.control} name="inverted" render={({ field }) => <Switch id="check-inverted" checked={field.value} onCheckedChange={field.onChange} />} />
        <FieldLabel htmlFor="check-inverted">Invert: healthy when the endpoint fails</FieldLabel>
      </Field>
      {problem ? (
        <ConsoleAlert type="error" title="Route 53 refused the health check">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
