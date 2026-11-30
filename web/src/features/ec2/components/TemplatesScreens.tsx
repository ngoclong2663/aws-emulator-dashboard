"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RefreshButton } from "@/components/console/RefreshButton";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { FormDialog } from "@/features/vpc/components/FormDialog";
import { SimpleTable } from "@/features/vpc/components/parts";
import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime, pluralize } from "@/lib/format";

import { launchTemplateApi } from "../api/ec2-api";
import { useEc2Mutation, useTemplate, useTemplates } from "../hooks/use-ec2";
import { launchFromTemplateSchema, type TLaunchFromTemplateBody } from "../schemas/ec2-schemas";
import type { TLaunchTemplateDetails } from "../types";
import { ComputeNotice } from "./ComputeNotice";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export function TemplatesScreen() {
  const query = useTemplates();
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: "Launch templates" }]} />
      <ConsoleContainer
        level={1}
        title="Launch templates"
        counter={query.data ? `(${query.data.launchTemplates.length})` : undefined}
        description="Saved launch settings, created by your infrastructure code."
        actions={<RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />}
      >
        {query.error instanceof ApiClientError && query.error.status === 503 ? (
          <EmulatorUnavailable message={query.error.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
        ) : query.isError ? (
          <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load launch templates: {query.error.message}</p>
        ) : query.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <SimpleTable
            rows={query.data.launchTemplates}
            keyOf={(t) => t.id}
            empty="No launch templates. Create one with Terraform or the AWS CLI."
            columns={[
              { header: "Name", cell: (t) => <span className="font-bold">{t.name}</span> },
              {
                header: "ID",
                cell: (t) => (
                  <Link href={`/ec2/launch-templates/${t.id}`} className={linkClass}>
                    {t.id}
                  </Link>
                ),
              },
              { header: "Default version", numeric: true, cell: (t) => t.defaultVersion },
              { header: "Latest version", numeric: true, cell: (t) => t.latestVersion },
              { header: "Created", cell: (t) => <span className="num">{formatDateTime(t.createdAt) ?? "-"}</span> },
            ]}
          />
        )}
      </ConsoleContainer>
    </PageContent>
  );
}

function LaunchDialog({ template, version, onClose }: { template: TLaunchTemplateDetails; version: number; onClose: () => void }) {
  const router = useRouter();
  const [count, setCount] = useState("1");
  const [subnetId, setSubnetId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const launch = useEc2Mutation((body: TLaunchFromTemplateBody) => launchTemplateApi(template.id, body));
  return (
    <FormDialog
      title="Launch from template"
      description={`${template.name}, version ${version}.`}
      submitLabel="Launch"
      pending={launch.isPending}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        const parsed = launchFromTemplateSchema.safeParse({ version, count: Number(count), subnetId: subnetId.trim() });
        if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the values");
        try {
          const { ids } = await launch.mutateAsync(parsed.data);
          toast.success(`Launching ${pluralize(ids.length, "instance")}`);
          onClose();
          router.push(ids.length === 1 ? `/ec2/instances/${ids[0]}` : "/ec2/instances");
        } catch (err) {
          setError(errorMessage(err, "The instance could not be launched"));
        }
      }}
    >
      <Field>
        <FieldLabel htmlFor="template-count">Number of instances</FieldLabel>
        <Input id="template-count" type="number" min={1} max={20} value={count} onChange={(e) => setCount(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="template-subnet">
          Subnet ID <span className="font-normal text-counter">- optional, overrides the template</span>
        </FieldLabel>
        <Input id="template-subnet" autoComplete="off" spellCheck={false} placeholder="subnet-…" value={subnetId} onChange={(e) => setSubnetId(e.target.value)} />
      </Field>
      {error ? <FieldError>{error}</FieldError> : null}
    </FormDialog>
  );
}

export function TemplateScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useTemplate(id);
  const [picked, setPicked] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const t = query.data;
  const err = query.error;
  const missing = err instanceof ApiClientError && (err.code === "LAUNCH_TEMPLATE_NOT_FOUND" || err.code === "VALIDATION_FAILED");
  const version = t?.versions.find((v) => String(v.version) === picked) ?? t?.versions.find((v) => v.isDefault) ?? t?.versions[0];
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: "Launch templates", href: "/ec2/launch-templates" }, { label: t?.name ?? id }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-2xl leading-8 font-bold break-all">{t?.name ?? id}</h1>
        <ConsoleButton variant="primary" disabled={!version} onClick={() => setLaunching(true)}>
          Launch instance
        </ConsoleButton>
      </div>
      <ComputeNotice />
      {missing ? (
        <ConsoleAlert
          type="error"
          title={`Launch template ${id} doesn't exist`}
          action={<ConsoleButton onClick={() => router.push("/ec2/launch-templates")}>Go to launch templates</ConsoleButton>}
        >
          It may have been deleted, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
      ) : query.isError ? (
        <ConsoleAlert type="error" title="Couldn't load the launch template">
          {err?.message}
        </ConsoleAlert>
      ) : !t || !version ? (
        <Skeleton className="h-64 w-full rounded-container" />
      ) : (
        <ConsoleContainer
          title={`Version ${version.version}`}
          counter={version.isDefault ? "default" : undefined}
          description={version.description ?? undefined}
          actions={
            <ConsoleSelect
              label="Version"
              className="w-48"
              value={String(version.version)}
              onChange={setPicked}
              options={t.versions.map((v) => ({ value: String(v.version), label: `Version ${v.version}${v.isDefault ? " (default)" : ""}` }))}
            />
          }
        >
          <pre tabIndex={0} aria-label="Launch template data" className="max-h-[32rem] overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-xs leading-5">
            {JSON.stringify(version.data, null, 2)}
          </pre>
        </ConsoleContainer>
      )}
      {t && version && launching ? <LaunchDialog template={t} version={version.version} onClose={() => setLaunching(false)} /> : null}
    </PageContent>
  );
}
