"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useTemplates } from "@/features/ec2/hooks/use-ec2";
import { useTargetGroups } from "@/features/elb/hooks/use-elb";
import { useTopology, useVpcs } from "@/features/vpc/hooks/use-vpc";
import { errorField, errorMessage } from "@/lib/form-errors";

import { usePutGroup } from "../hooks/use-autoscaling";
import { issuesOf, numberOf } from "../lib/form";
import { groupSchema } from "../schemas/autoscaling-schemas";
import type { TGroupDetails } from "../types";

const err = (message: string | undefined) => (message ? [{ message }] : []);

function Checks({ label, items, picked, onChange }: { label: string; items: { id: string; text: string; hint?: string }[]; picked: string[]; onChange: (next: string[]) => void }) {
  return (
    <ul aria-label={label} className="flex max-h-48 flex-col gap-2 overflow-y-auto">
      {items.map((i) => (
        <li key={i.id}>
          <label className="flex cursor-pointer items-start gap-2">
            <Checkbox className="mt-0.5" checked={picked.includes(i.id)} onCheckedChange={(on) => onChange(on ? [...picked, i.id] : picked.filter((x) => x !== i.id))} />
            <span className="min-w-0 break-all">
              {i.text}
              {i.hint ? <span className="block text-xs text-counter">{i.hint}</span> : null}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Create a group (`group` null) or change one. */
export function GroupDialog({ group, onClose, onSaved }: { group: TGroupDetails | null; onClose: () => void; onSaved: (name: string) => void }) {
  const save = usePutGroup();
  const templates = useTemplates();
  const vpcs = useVpcs();
  const [name, setName] = useState(group?.name ?? "");
  const [templateId, setTemplateId] = useState(group?.template?.id ?? "");
  const [version, setVersion] = useState(group?.template?.version ?? "$Latest");
  const [vpcPick, setVpcPick] = useState(group?.vpcId ?? "");
  const [subnetIds, setSubnetIds] = useState<string[]>(group?.subnetIds ?? []);
  const [min, setMin] = useState(String(group?.min ?? 1));
  const [desired, setDesired] = useState(String(group?.desired ?? 2));
  const [max, setMax] = useState(String(group?.max ?? 4));
  const [healthCheckType, setHealthCheckType] = useState<"EC2" | "ELB">(group?.healthCheckType === "ELB" ? "ELB" : "EC2");
  const [grace, setGrace] = useState(String(group?.healthCheckGrace ?? 300));
  const [targetGroupArns, setTargetGroupArns] = useState<string[]>(group?.targetGroupArns ?? []);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);

  // Untouched choices follow the lists as they arrive.
  const vpc = vpcPick || (vpcs.data?.vpcs.find((v) => v.isDefault) ?? vpcs.data?.vpcs[0])?.id || "";
  const topology = useTopology(vpc, vpc !== "");
  const targetGroups = useTargetGroups({ vpc });
  const allTemplates = templates.data?.launchTemplates ?? [];
  const template = templateId || allTemplates[0]?.id || "";
  const picked = allTemplates.find((t) => t.id === template);
  const subnets = topology.data?.subnets ?? [];
  const tgs = (targetGroups.data?.targetGroups ?? []).filter((t) => t.targetType === "instance");

  const submit = () => {
    const body = {
      create: group === null,
      name,
      templateId: template,
      templateVersion: version,
      subnetIds: subnetIds.filter((id) => subnets.some((s) => s.id === id)),
      min: numberOf(min),
      max: numberOf(max),
      desired: numberOf(desired),
      healthCheckType,
      healthCheckGrace: numberOf(grace),
      targetGroupArns: targetGroupArns.filter((arn) => tgs.some((t) => t.arn === arn)),
    };
    const parsed = groupSchema.safeParse(body);
    if (!parsed.success) {
      setIssues(issuesOf(parsed.error));
      return;
    }
    setIssues({});
    setProblem(null);
    save.mutate(parsed.data, {
      onSuccess: ({ name: saved }) => {
        toast.success(group ? `Group ${saved} saved` : `Group ${saved} created`);
        onSaved(saved);
        onClose();
      },
      onError: (e) => {
        const field = errorField(e);
        if (field) setIssues({ [field]: errorMessage(e, "Auto Scaling refused the group") });
        else setProblem(errorMessage(e, "Auto Scaling refused the group"));
      },
    });
  };

  return (
    <FormDialog
      title={group ? `Edit ${group.name}` : "Create Auto Scaling group"}
      description="The group launches instances from the template in the subnets you pick, and keeps their number between the minimum and the maximum."
      submitLabel={group ? "Save" : "Create group"}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {group ? null : (
        <Field data-invalid={Boolean(issues.name)}>
          <FieldLabel htmlFor="group-name">Name</FieldLabel>
          <Input id="group-name" autoComplete="off" value={name} aria-invalid={Boolean(issues.name)} onChange={(e) => setName(e.target.value)} />
          <FieldError errors={err(issues.name)} />
        </Field>
      )}
      <Field data-invalid={Boolean(issues.templateId)}>
        <FieldLabel>Launch template</FieldLabel>
        {templates.data && !allTemplates.length ? (
          <FieldDescription>No launch template yet: create one under EC2, Launch templates.</FieldDescription>
        ) : (
          <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
            <ConsoleSelect label="Launch template" value={template} onChange={setTemplateId} options={allTemplates.map((t) => ({ value: t.id, label: `${t.name} (${t.id})` }))} />
            <ConsoleSelect
              label="Version"
              value={version}
              onChange={setVersion}
              options={[
                { value: "$Latest", label: "Latest" },
                { value: "$Default", label: "Default" },
                ...Array.from({ length: picked?.latestVersion ?? 0 }, (_, i) => ({ value: String(i + 1), label: `Version ${i + 1}` })),
              ]}
            />
          </div>
        )}
        <FieldDescription>Latest: an instance refresh or a new launch uses each new version.</FieldDescription>
        <FieldError errors={err(issues.templateId ?? issues.templateVersion)} />
      </Field>
      <Field data-invalid={Boolean(issues.subnetIds)}>
        <FieldLabel>Network</FieldLabel>
        <ConsoleSelect
          label="VPC"
          value={vpc}
          onChange={(v) => {
            setVpcPick(v);
            setSubnetIds([]);
            setTargetGroupArns([]);
          }}
          options={(vpcs.data?.vpcs ?? []).map((v) => ({ value: v.id, label: `${v.name ?? v.id} (${v.cidrs.join(", ")})` }))}
        />
        {topology.data && !subnets.length ? (
          <FieldDescription>This VPC has no subnets.</FieldDescription>
        ) : (
          <Checks label="Subnets" items={subnets.map((s) => ({ id: s.id, text: `${s.name ?? s.id} (${s.cidr})`, hint: `${s.availabilityZone}, ${s.kind}` }))} picked={subnetIds} onChange={setSubnetIds} />
        )}
        <FieldDescription>Pick subnets in two or more zones: the group spreads its instances over them.</FieldDescription>
        <FieldError errors={err(issues.subnetIds)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        {(
          [
            ["min", "Minimum", min, setMin],
            ["desired", "Desired", desired, setDesired],
            ["max", "Maximum", max, setMax],
          ] as const
        ).map(([key, label, value, set]) => (
          <Field key={key} data-invalid={Boolean(issues[key])}>
            <FieldLabel htmlFor={`group-${key}`}>{label}</FieldLabel>
            <Input id={`group-${key}`} inputMode="numeric" className="num" value={value} aria-invalid={Boolean(issues[key])} onChange={(e) => set(e.target.value)} />
            <FieldError errors={err(issues[key])} />
          </Field>
        ))}
      </div>
      <Field>
        <FieldLabel>Health check</FieldLabel>
        <RadioRow
          label="Health check type"
          value={healthCheckType}
          onChange={setHealthCheckType}
          options={[
            { value: "EC2", label: "EC2", hint: "Replace an instance EC2 says is impaired" },
            { value: "ELB", label: "EC2 and load balancer", hint: "Also when its target group says unhealthy" },
          ]}
        />
      </Field>
      <Field data-invalid={Boolean(issues.healthCheckGrace)}>
        <FieldLabel htmlFor="group-grace">Grace period (seconds)</FieldLabel>
        <Input id="group-grace" inputMode="numeric" className="num" value={grace} aria-invalid={Boolean(issues.healthCheckGrace)} onChange={(e) => setGrace(e.target.value)} />
        <FieldDescription>How long a new instance has before its health counts.</FieldDescription>
        <FieldError errors={err(issues.healthCheckGrace)} />
      </Field>
      <Field data-invalid={Boolean(issues.targetGroupArns)}>
        <FieldLabel>Target groups</FieldLabel>
        {tgs.length ? (
          <Checks label="Target groups" items={tgs.map((t) => ({ id: t.arn, text: t.name, hint: t.protocol ? `${t.protocol}:${t.port ?? ""}` : undefined }))} picked={targetGroupArns} onChange={setTargetGroupArns} />
        ) : (
          <FieldDescription>No target group of instances in this VPC.</FieldDescription>
        )}
        <FieldDescription>The group registers its instances in them, so a load balancer reaches new ones.</FieldDescription>
        <FieldError errors={err(issues.targetGroupArns)} />
      </Field>
      {problem ? (
        <ConsoleAlert type="error" title="Auto Scaling refused the group">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
