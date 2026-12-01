"use client";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

import type { TNetworkForm } from "../hooks/use-network";

type NetworkFieldsProps = { network: TNetworkForm; errors: { subnetGroup?: string; securityGroupIds?: string }; onChange: () => void };

export function NetworkFields({ network, errors, onChange }: NetworkFieldsProps) {
  return (
    <>
      <Field>
        <FieldLabel>Subnet group</FieldLabel>
        {network.error ? (
          <FieldError>{network.error.message}</FieldError>
        ) : !network.isReady ? (
          <Skeleton className="h-8 w-full" />
        ) : network.options.length ? (
          <ConsoleSelect
            label="Subnet group"
            value={network.value}
            options={network.options}
            onChange={(next) => {
              network.pick(next);
              onChange();
            }}
          />
        ) : (
          <FieldDescription>There is no default VPC and no subnet group. Create one with Terraform or the AWS CLI.</FieldDescription>
        )}
        {errors.subnetGroup ? <FieldError>{errors.subnetGroup}</FieldError> : null}
      </Field>
      <Field>
        <FieldLabel>
          Security groups <span className="font-normal text-counter">- optional</span>
        </FieldLabel>
        <FieldDescription>None: the VPC&apos;s default group.</FieldDescription>
        <div className="flex flex-col gap-1.5">
          {network.securityGroups.map((g) => (
            <label key={g.id} className="flex w-fit items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={network.groupIds.includes(g.id)}
                onChange={() => {
                  network.toggleGroup(g.id);
                  onChange();
                }}
              />
              <span>
                {g.name} <span className="font-mono text-[13px] text-counter">{g.id}</span>
              </span>
            </label>
          ))}
        </div>
        {errors.securityGroupIds ? <FieldError>{errors.securityGroupIds}</FieldError> : null}
      </Field>
    </>
  );
}

type CheckRowProps = { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void };

export function CheckRow({ label, hint, checked, onChange }: CheckRowProps) {
  return (
    <label className="flex w-fit cursor-pointer items-start gap-2">
      <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block font-bold">{label}</span>
        {hint ? <span className="text-xs text-counter">{hint}</span> : null}
      </span>
    </label>
  );
}

type TextRowProps = { id: string; label: string; hint?: string; error?: string; number?: boolean; value: string; onChange: (value: string) => void };

export function TextRow({ id, label, hint, error, number = false, value, onChange }: TextRowProps) {
  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} type={number ? "number" : "text"} className={number ? "max-w-40" : undefined} autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}
