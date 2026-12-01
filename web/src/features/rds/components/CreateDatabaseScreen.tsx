"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";

import { useCreateDatabase } from "../hooks/use-create-database";
import { databaseHref } from "../lib/status";
import { USERNAME_MAX } from "../schemas/rds-schemas";
import { CheckRow, NetworkFields, TextRow } from "./NetworkFields";
import { RdsNotice, ROOT } from "./parts";

export function CreateDatabaseScreen() {
  const router = useRouter();
  const f = useCreateDatabase((id) => {
    toast.success(`Creating database ${id}`);
    router.push(databaseHref(id, false));
  });
  const { values, errors, set, options } = f;
  const unavailable = options.error instanceof ApiClientError && options.error.status === 503;

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[ROOT, { label: "Databases", href: "/rds/databases" }, { label: "Create" }]} />
      <h1 className="text-2xl leading-8 font-bold">Create database</h1>
      <RdsNotice />
      {unavailable ? (
        <EmulatorUnavailable message={options.error?.message ?? ""} onRetry={() => options.refetch()} isRetrying={options.isFetching} />
      ) : (
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void f.submit();
          }}
        >
          <ConsoleContainer title="Engine">
            <div className="flex max-w-2xl flex-col gap-5">
              <RadioRow
                label="Engine"
                value={values.engine}
                onChange={(engine) => set({ engine })}
                options={[
                  { value: "postgres", label: "PostgreSQL" },
                  { value: "mysql", label: "MySQL" },
                  { value: "mariadb", label: "MariaDB" },
                ]}
              />
              <Field>
                <FieldLabel>Version</FieldLabel>
                {f.version ? <ConsoleSelect label="Version" value={f.version} options={f.versions.map((v) => ({ value: v, label: v }))} onChange={f.setVersion} /> : <Skeleton className="h-8 w-full" />}
                {errors.engineVersion ? <FieldError>{errors.engineVersion}</FieldError> : null}
                {options.isError ? <FieldError>{options.error.message}</FieldError> : null}
              </Field>
            </div>
          </ConsoleContainer>

          <ConsoleContainer title="Settings" description="Secrets Manager makes and keeps the master password: the database's page links to it.">
            <div className="flex max-w-2xl flex-col gap-5">
              <TextRow id="db-id" label="Identifier" hint="Letters, digits and hyphens." error={errors.id} value={values.id} onChange={(id) => set({ id })} />
              <TextRow id="db-user" label="Master user" hint={`At most ${USERNAME_MAX[values.engine]} letters, digits and underscores.`} error={errors.username} value={values.username} onChange={(username) => set({ username })} />
              <TextRow id="db-name" label="Database name" hint="Leave empty to create none." error={errors.databaseName} value={values.databaseName} onChange={(databaseName) => set({ databaseName })} />
            </div>
          </ConsoleContainer>

          <ConsoleContainer title="Size">
            <div className="flex max-w-2xl flex-col gap-5">
              <Field>
                <FieldLabel>Class</FieldLabel>
                {f.instanceClass ? <ConsoleSelect label="Class" value={f.instanceClass} options={f.classes.map((c) => ({ value: c, label: c }))} onChange={f.setClass} /> : <Skeleton className="h-8 w-full" />}
                {errors.instanceClass ? <FieldError>{errors.instanceClass}</FieldError> : null}
              </Field>
              <TextRow id="db-storage" number label="Storage (GiB)" hint="It can grow later, never shrink." error={errors.storage} value={values.storage} onChange={(storage) => set({ storage })} />
              <RadioRow
                label="Storage type"
                value={values.storageType}
                onChange={(storageType) => set({ storageType })}
                options={[
                  { value: "gp3", label: "gp3", hint: "General purpose" },
                  { value: "gp2", label: "gp2", hint: "The previous generation" },
                ]}
              />
              <CheckRow label="Multi-AZ" hint="A standby in another zone. The emulator only records it." checked={values.multiAz} onChange={(multiAz) => set({ multiAz })} />
            </div>
          </ConsoleContainer>

          <ConsoleContainer title="Network" description="The emulator records it, and attaches nothing.">
            <div className="flex max-w-2xl flex-col gap-5">
              <NetworkFields network={f.network} errors={errors} onChange={f.networkChanged} />
            </div>
          </ConsoleContainer>

          <ConsoleContainer title="Protection">
            <div className="flex max-w-2xl flex-col gap-5">
              <TextRow id="db-backups" number label="Keep backups (days)" hint="0 turns them off." error={errors.backupDays} value={values.backupDays} onChange={(backupDays) => set({ backupDays })} />
              <CheckRow label="Deletion protection" hint="It must be turned off before the database can be deleted." checked={values.deletionProtection} onChange={(deletionProtection) => set({ deletionProtection })} />
            </div>
          </ConsoleContainer>

          {errors.root ? <FieldError>{errors.root}</FieldError> : null}
          <div className="flex justify-end gap-2">
            <ConsoleButton type="button" variant="link" onClick={() => router.push("/rds/databases")}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={f.isPending || f.isBlocked}>
              {f.isPending ? "Creating…" : "Create database"}
            </ConsoleButton>
          </div>
        </form>
      )}
    </PageContent>
  );
}
