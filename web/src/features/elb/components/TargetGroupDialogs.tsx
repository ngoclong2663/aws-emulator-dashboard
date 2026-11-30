"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useInstances } from "@/features/ec2/hooks/use-ec2";
import { useVpcs } from "@/features/vpc/hooks/use-vpc";
import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { createTargetGroupApi, registerTargetsApi, updateHealthCheckApi } from "../api/elb-api";
import { useElbMutation } from "../hooks/use-elb";
import { targetGroupHref } from "../lib/arn";
import { createTargetGroupSchema, healthCheckSchema, targetsSchema, type THealthCheckBody, type TTargetsBody } from "../schemas/elb-schemas";
import type { TTargetGroupDetails } from "../types";
import { EMPTY_HEALTH, HealthCheckFields, toHealthBody, toHealthForm } from "./HealthCheckFields";

type TErrors = Partial<Record<string, string>>;
type TIssue = { path: PropertyKey[]; message: string };

/** The first problem of each field. */
function toErrors(issues: TIssue[]): TErrors {
  const found: TErrors = {};
  for (const issue of issues) found[String(issue.path[0] ?? "root")] ??= issue.message;
  return found;
}

/** An error goes as soon as what it is about changes. Interval and timeout are compared, so they go together. */
function without(errors: TErrors, ...fields: string[]): TErrors {
  const gone = fields.includes("interval") ? [...fields, "timeout"] : fields;
  return Object.fromEntries(Object.entries(errors).filter(([f]) => f !== "root" && !gone.includes(f)));
}

const PROTOCOLS = [
  { value: "HTTP", label: "HTTP (application load balancer)" },
  { value: "HTTPS", label: "HTTPS (application load balancer)" },
  { value: "TCP", label: "TCP (network load balancer)" },
];

export function CreateTargetGroupDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const vpcs = useVpcs();
  const [name, setName] = useState("");
  const [targetType, setTargetType] = useState<"instance" | "ip">("instance");
  const [protocol, setProtocol] = useState("HTTP");
  const [port, setPort] = useState("80");
  const [pickedVpc, setVpc] = useState("");
  const [health, setHealth] = useState(EMPTY_HEALTH);
  const [errors, setErrors] = useState<TErrors>({});
  const create = useElbMutation(createTargetGroupApi);
  const change = (apply: () => void, ...fields: string[]) => {
    apply();
    setErrors((e) => without(e, ...fields));
  };
  const vpcId = pickedVpc || ((vpcs.data?.vpcs.find((v) => v.isDefault) ?? vpcs.data?.vpcs[0])?.id ?? "");

  const submit = async () => {
    const parsed = createTargetGroupSchema.safeParse({ name, targetType, protocol, port: port.trim() === "" ? 0 : Number(port), vpcId, ...toHealthBody(health) });
    if (!parsed.success) return setErrors(toErrors(parsed.error.issues));
    setErrors({});
    try {
      const { arn } = await create.mutateAsync(parsed.data);
      toast.success(`Created target group ${parsed.data.name}`);
      onClose();
      router.push(targetGroupHref(arn));
    } catch (err) {
      const exists = err instanceof ApiClientError && err.code === "TARGET_GROUP_ALREADY_EXISTS";
      setErrors({ [exists ? "name" : (errorField(err) ?? "root")]: errorMessage(err, "The target group could not be created") });
    }
  };

  return (
    <FormDialog
      title="Create target group"
      description="Where a load balancer sends requests. Only the health check can change later."
      submitLabel="Create target group"
      pending={create.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="tg-name">Name</FieldLabel>
        <Input id="tg-name" autoComplete="off" spellCheck={false} value={name} onChange={(e) => change(() => setName(e.target.value), "name")} />
        {errors.name ? <FieldError>{errors.name}</FieldError> : null}
      </Field>
      <RadioRow
        label="Targets"
        value={targetType}
        onChange={setTargetType}
        options={[
          { value: "instance", label: "Instances", hint: "Running EC2 instances" },
          { value: "ip", label: "IP addresses", hint: "Private addresses in the VPC" },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <Field data-invalid={Boolean(errors.protocol)}>
          <FieldLabel>Protocol</FieldLabel>
          <ConsoleSelect
            label="Protocol"
            value={protocol}
            options={PROTOCOLS}
            onChange={(next) => {
              // Each kind of group starts from the check AWS would give it.
              change(() => {
                setProtocol(next);
                setHealth((h) => ({ ...h, checkProtocol: next }));
              }, "protocol", "checkProtocol", "path", "matcher");
            }}
          />
          {errors.protocol ? <FieldError>{errors.protocol}</FieldError> : null}
        </Field>
        <Field data-invalid={Boolean(errors.port)}>
          <FieldLabel htmlFor="tg-port">Port</FieldLabel>
          <Input id="tg-port" type="number" min={1} max={65535} value={port} onChange={(e) => change(() => setPort(e.target.value), "port")} />
          {errors.port ? <FieldError>{errors.port}</FieldError> : null}
        </Field>
      </div>
      <Field data-invalid={Boolean(errors.vpcId)}>
        <FieldLabel>VPC</FieldLabel>
        <ConsoleSelect label="VPC" value={vpcId} options={(vpcs.data?.vpcs ?? []).map((v) => ({ value: v.id, label: `${v.name ?? (v.isDefault ? "default" : v.id)} (${v.cidrs.join(", ")})` }))} onChange={(id) => change(() => setVpc(id), "vpcId")} />
        {errors.vpcId ? <FieldError>{errors.vpcId}</FieldError> : null}
      </Field>
      <HealthCheckFields value={health} onChange={(next, changed) => change(() => setHealth(next), ...changed)} groupProtocol={protocol} errors={errors} />
      {errors.root ? <FieldError>{errors.root}</FieldError> : null}
    </FormDialog>
  );
}

export function HealthCheckDialog({ group, onClose }: { group: TTargetGroupDetails; onClose: () => void }) {
  const [health, setHealth] = useState(() => toHealthForm(group.healthCheck));
  const [errors, setErrors] = useState<TErrors>({});
  const save = useElbMutation((body: THealthCheckBody) => updateHealthCheckApi(group.arn, body));
  const submit = async () => {
    const parsed = healthCheckSchema.safeParse(toHealthBody(health));
    if (!parsed.success) return setErrors(toErrors(parsed.error.issues));
    setErrors({});
    try {
      await save.mutateAsync(parsed.data);
      toast.success("Saved the health check");
      onClose();
    } catch (err) {
      setErrors({ [errorField(err) ?? "root"]: errorMessage(err, "The health check could not be saved") });
    }
  };
  return (
    <FormDialog
      title="Edit health check"
      description="The emulator keeps these settings, but its checks never reach a target."
      submitLabel="Save"
      pending={save.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <HealthCheckFields value={health} onChange={(next, changed) => {
          setHealth(next);
          setErrors((e) => without(e, ...changed));
        }} groupProtocol={group.protocol ?? ""} errors={errors} />
      {errors.root ? <FieldError>{errors.root}</FieldError> : null}
    </FormDialog>
  );
}

export function RegisterTargetsDialog({ group, onClose }: { group: TTargetGroupDetails; onClose: () => void }) {
  const byInstance = group.targetType === "instance";
  const instances = useInstances();
  // AWS takes running instances of the group's VPC only.
  const choices = (instances.data?.instances ?? []).filter((i) => i.state === "running" && i.vpcId === group.vpcId);
  const [picked, setPicked] = useState<string[]>([]);
  const [rows, setRows] = useState([""]);
  const [port, setPort] = useState(String(group.port ?? ""));
  const [error, setError] = useState<string | null>(null);
  const save = useElbMutation((body: TTargetsBody) => registerTargetsApi(group.arn, body));

  const changeRows = (next: string[]) => {
    setRows(next);
    setError(null);
  };

  const submit = async () => {
    const ids = byInstance ? picked : rows.map((r) => r.trim()).filter(Boolean);
    const parsed = targetsSchema.safeParse({ targets: ids.map((id) => ({ id, port: port.trim() === "" ? null : Number(port) })) });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the targets");
    try {
      await save.mutateAsync(parsed.data);
      toast.success(`Registered ${pluralize(ids.length, "target")}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err, "The targets could not be registered"));
    }
  };

  return (
    <FormDialog
      title="Register targets"
      description={`In target group ${group.name}.`}
      submitLabel="Register"
      pending={save.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {byInstance ? (
        <Field>
          <FieldLabel>Instances</FieldLabel>
          {instances.isError ? <FieldError>Couldn&apos;t load the instances: {instances.error.message}</FieldError> : null}
          {instances.data && choices.length === 0 ? <FieldDescription>No instance is running in this VPC.</FieldDescription> : null}
          <div className="flex flex-col gap-1.5">
            {choices.map((i) => (
              <label key={i.id} className="flex w-fit items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={picked.includes(i.id)}
                  onChange={() => {
                    setPicked((current) => (current.includes(i.id) ? current.filter((id) => id !== i.id) : [...current, i.id]));
                    setError(null);
                  }}
                />
                <span>
                  {i.name ?? i.id} <span className="font-mono text-[13px] text-counter">{i.name ? i.id : ""}</span>
                </span>
              </label>
            ))}
          </div>
        </Field>
      ) : (
        <Field>
          <FieldLabel>IP addresses</FieldLabel>
          <div className="flex flex-col items-start gap-2">
            {rows.map((row, i) => (
              <div key={i} className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2">
                <Input aria-label={`IP address ${i + 1}`} autoComplete="off" spellCheck={false} placeholder="10.0.1.20" value={row} onChange={(e) => changeRows(rows.map((r, n) => (n === i ? e.target.value : r)))} />
                <ConsoleButton type="button" aria-label={`Remove IP address ${i + 1}`} disabled={rows.length === 1} onClick={() => changeRows(rows.filter((_, n) => n !== i))}>
                  Remove
                </ConsoleButton>
              </div>
            ))}
            <ConsoleButton type="button" onClick={() => setRows([...rows, ""])}>
              Add IP address
            </ConsoleButton>
          </div>
          <FieldDescription>Private addresses in the VPC&apos;s range.</FieldDescription>
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="target-port">Port</FieldLabel>
        <Input id="target-port" type="number" min={1} max={65535} className="max-w-40" value={port} onChange={(e) => setPort(e.target.value)} />
      </Field>
      {error ? <FieldError>{error}</FieldError> : null}
    </FormDialog>
  );
}
