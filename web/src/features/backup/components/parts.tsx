"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { StatusIndicator, type TStatus } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { useRoles } from "@/features/iam/hooks/use-iam-queries";

import { useVaults } from "../hooks/use-backup";
import { JOBS_HREF, nameOfArn, planHref, resourceHref, vaultHref } from "../lib/backup";

export { CheckList, linkClass, mono, none, stamp, Toggle } from "@/features/stepfunctions/components/parts";

export const ROOT = { label: "AWS Backup", href: JOBS_HREF };

export const err = (message: string | undefined) => (message ? [{ message }] : []);

export const BackupNotice = () => (
  <ConsoleAlert>
    <span className="block max-w-[75ch]">
      AWS Emulator backs up and restores DynamoDB tables for real, and checks the backup role&apos;s permissions. S3, EBS and EFS backups complete with 0 bytes and can&apos;t be restored. Backup plans are kept, but their schedules never start a job: back up on demand instead.
    </span>
  </ConsoleAlert>
);

const STATE_TYPES: Record<string, TStatus> = {
  COMPLETED: "success",
  FAILED: "error",
  ABORTED: "error",
  EXPIRED: "stopped",
  PARTIAL: "warning",
  CREATED: "pending",
  PENDING: "pending",
  RUNNING: "pending",
  ABORTING: "pending",
};

const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export const JobState = ({ state }: { state: string }) => <StatusIndicator type={STATE_TYPES[state] ?? "info"}>{titleCase(state || "Unknown")}</StatusIndicator>;

export const VaultLink = ({ name }: { name: string | null }) =>
  name ? (
    <Link href={vaultHref(name)} className="font-bold break-all text-link hover:text-link-hover hover:underline">
      {name}
    </Link>
  ) : (
    <span className="text-counter">-</span>
  );

export const PlanLink = ({ id, name }: { id: string; name: string }) => (
  <Link href={planHref(id)} className="font-bold break-all text-link hover:text-link-hover hover:underline">
    {name}
  </Link>
);

/** A resource's name, linked to its page when the console has one. */
export function ResourceName({ arn, name }: { arn: string | null; name?: string | null }) {
  if (!arn) return <span className="text-counter">-</span>;
  const href = resourceHref(arn);
  const label = name || nameOfArn(arn);
  return href ? (
    <Link href={href} className="break-all text-link hover:text-link-hover hover:underline">
      {label}
    </Link>
  ) : (
    <span className="break-all">{label}</span>
  );
}

export function RoleSelect({ value, onChange, issue, hint }: { value: string; onChange: (v: string) => void; issue?: string; hint: string }) {
  const roles = useRoles(true);
  const list = roles.data?.roles ?? [];
  const trusts = (entities: string[]) => entities.some((e) => e.includes("backup.amazonaws.com"));
  const options = [...list]
    .filter((r) => !r.serviceLinked)
    .sort((a, b) => Number(trusts(b.trustedEntities)) - Number(trusts(a.trustedEntities)) || a.name.localeCompare(b.name))
    .map((r) => ({ value: r.arn, label: trusts(r.trustedEntities) ? r.name : `${r.name} (doesn't trust AWS Backup)` }));
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel>IAM role</FieldLabel>
      {options.length ? (
        <ConsoleSelect label="IAM role" value={value} onChange={onChange} options={options} />
      ) : (
        <p className="text-sm">{roles.isPending ? "Loading the roles…" : "No roles yet: create one that backup.amazonaws.com can assume on the IAM pages."}</p>
      )}
      <FieldDescription>{hint}</FieldDescription>
      <FieldError errors={err(issue)} />
    </Field>
  );
}

export function VaultSelect({ label = "Backup vault", value, onChange, issue, hint, except }: { label?: string; value: string; onChange: (v: string) => void; issue?: string; hint?: string; except?: string }) {
  const vaults = useVaults();
  const options = (vaults.data?.vaults ?? []).filter((v) => v.name !== except).map((v) => ({ value: v.name, label: v.locked ? `${v.name} (locked)` : v.name }));
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel>{label}</FieldLabel>
      {options.length ? (
        <ConsoleSelect label={label} value={value} onChange={onChange} options={options} />
      ) : (
        <p className="text-sm">{vaults.isPending ? "Loading the vaults…" : "No other vaults: create one first."}</p>
      )}
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      <FieldError errors={err(issue)} />
    </Field>
  );
}
