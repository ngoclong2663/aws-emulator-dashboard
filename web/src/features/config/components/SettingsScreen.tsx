"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { PolicyFix } from "@/features/cloudtrail/components/PolicyFix";
import { BucketSelect } from "@/features/cloudtrail/components/TrailDialog";
import { useRoles } from "@/features/iam/hooks/use-iam-queries";
import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";

import { useConfigStatus, useRecording, useSetup } from "../hooks/use-config";
import { bucketHref } from "@/features/cloudtrail/lib/cloudtrail";
import { roleHref } from "@/features/stepfunctions/lib/stepfunctions";

import { RESOURCES_HREF } from "../lib/config";
import { setupSchema } from "../schemas/config-schemas";
import type { TConfigStatus, TTypeCount } from "../types";
import { CheckList, ConfigNotice, linkClass, mono, none, ROOT, stamp, Toggle } from "./parts";

const err = (message: string | undefined) => (message ? [{ message }] : []);

function RoleSelect({ value, onChange, issue }: { value: string; onChange: (v: string) => void; issue?: string }) {
  const roles = useRoles(true);
  const list = roles.data?.roles ?? [];
  const trusts = (entities: string[]) => entities.some((e) => e.includes("config.amazonaws.com"));
  const options = [...list]
    .sort((a, b) => Number(trusts(b.trustedEntities)) - Number(trusts(a.trustedEntities)) || a.name.localeCompare(b.name))
    .map((r) => ({ value: r.arn, label: trusts(r.trustedEntities) ? r.name : `${r.name} (doesn't trust Config)` }));
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel>Role</FieldLabel>
      {options.length ? (
        <ConsoleSelect label="Role" value={value} onChange={onChange} options={options} />
      ) : (
        <p className="text-sm">{roles.isPending ? "Loading the roles…" : "No roles yet: create one that config.amazonaws.com can assume on the IAM pages."}</p>
      )}
      <FieldDescription>The role Config assumes to read your resources and write to the bucket. Its trust policy must allow config.amazonaws.com.</FieldDescription>
      <FieldError errors={err(issue)} />
    </Field>
  );
}

function SetupDialog({ status, onClose }: { status: TConfigStatus; onClose: () => void }) {
  const setup = useSetup();
  const f = useDialogSave(setup, "Config refused the setup");
  const [roleArn, setRoleArn] = useState(status.recorder?.roleArn ?? "");
  const [bucket, setBucket] = useState(status.channel?.bucket ?? "");
  const [prefix, setPrefix] = useState(status.channel?.prefix ?? "");
  const [start, setStart] = useState(true);
  const e = setup.error;
  const needed = e instanceof ApiClientError && e.code === "BUCKET_POLICY_MISSING" ? String(e.details?.needed ?? "") : "";
  const submit = () => f.save(setupSchema, { roleArn, bucket, prefix, start }, { toast: () => (start ? "Config set up and recording" : "Config set up"), then: onClose });
  return (
    <FormDialog
      title={status.recorder ? "Change the recorder and delivery channel" : "Set up Config"}
      description="Config needs a recorder, which reads your resources with a role, and a delivery channel, which writes snapshots to a bucket."
      submitLabel="Save"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
    >
      {needed ? <PolicyFix service="config" bucket={bucket} prefix={prefix} needed={needed} title={`Config refused: the policy of ${bucket} doesn't let it deliver`} onAdded={submit} /> : <Refused problem={f.problem} title="Not saved" />}
      <RoleSelect value={roleArn} onChange={setRoleArn} issue={f.issues.roleArn} />
      <BucketSelect value={bucket} onChange={setBucket} issue={f.issues.bucket} hint="The bucket's policy must let config.amazonaws.com read its ACL, list it and write under AWSLogs/<account>/Config/." />
      <TextField id="config-prefix" label="Key prefix (optional)" value={prefix} onChange={setPrefix} issue={f.issues.prefix} hint="Snapshots go under <prefix>/AWSLogs/<account>/Config/." mono />
      <Toggle checked={start} onChange={setStart} label="Start recording" hint="Records S3 buckets and SQS queues. A running recorder fills event history in minutes." />
    </FormDialog>
  );
}

function RecorderPanel({ status }: { status: TConfigStatus }) {
  const r = status.recorder;
  const c = status.channel;
  return (
    <ConsoleContainer title="Recorder and delivery channel">
      <KeyValueGrid
        items={[
          { label: "Recording", value: r ? r.recording ? <StatusIndicator type="success">Recording</StatusIndicator> : <StatusIndicator type="stopped">Stopped</StatusIndicator> : none },
          { label: "Recorder", value: r ? mono(r.name) : none },
          {
            label: "Role",
            value: r ? (
              <Link href={roleHref(r.roleName)} className={`${linkClass} break-all`}>
                {r.roleName}
              </Link>
            ) : (
              none
            ),
          },
          { label: "Resource types", value: r ? (r.allSupported ? "Every supported type (S3 buckets and SQS queues here)" : r.types.join(", ") || none) : none },
          { label: "Last status", value: r?.lastStatus ?? none },
          { label: "Last started", value: stamp(r?.lastStart ?? null) },
          { label: "Last stopped", value: stamp(r?.lastStop ?? null) },
          { label: "Delivery channel", value: c ? mono(c.name) : none },
          {
            label: "Bucket",
            value: c ? (
              <Link href={bucketHref(c.bucket)} className={`${linkClass} break-all`}>
                {c.bucket}
              </Link>
            ) : (
              none
            ),
          },
          { label: "Key prefix", value: c?.prefix ? mono(c.prefix) : none },
        ]}
      />
    </ConsoleContainer>
  );
}

export function SettingsScreen() {
  const query = useConfigStatus();
  const recording = useRecording();
  const [editing, setEditing] = useState(false);
  const s = query.data;
  const on = Boolean(s?.recorder?.recording);
  return (
    <ListPage
      root={ROOT}
      title="Settings"
      count={undefined}
      description="Whether Config records, with which role, and where it delivers. The checks below say what stops it."
      notice={<ConfigNotice />}
      query={query}
      actions={
        <>
          {s?.recorder ? (
            <ConsoleButton
              disabled={recording.isPending}
              onClick={() =>
                recording.mutate(!on, {
                  onSuccess: () => toast.success(on ? "The recorder stopped" : "The recorder is recording"),
                  onError: (e) => toast.error(errorMessage(e, "Config refused")),
                })
              }
            >
              {on ? "Stop recording" : "Start recording"}
            </ConsoleButton>
          ) : null}
          <ConsoleButton variant="primary" disabled={!s} onClick={() => setEditing(true)}>
            {s?.recorder ? "Edit" : "Set up"}
          </ConsoleButton>
        </>
      }
      after={
        s ? (
          <>
            <RecorderPanel status={s} />
            <ConsoleContainer title="Recorded resources" description="How many of each type the recorder has saved.">
              <SimpleTable<TTypeCount>
                rows={s.counts}
                keyOf={(t) => t.type}
                empty="Nothing recorded yet."
                columns={[
                  {
                    header: "Type",
                    cell: (t) => (
                      <Link href={RESOURCES_HREF} className={linkClass}>
                        {t.label}
                      </Link>
                    ),
                  },
                  { header: "Resources", numeric: true, cell: (t) => <span className="num">{t.count}</span> },
                ]}
              />
            </ConsoleContainer>
            {editing ? <SetupDialog status={s} onClose={() => setEditing(false)} /> : null}
          </>
        ) : null
      }
    >
      {s ? (
        <div className="flex flex-col gap-3">
          <p aria-label="Verdict" className="max-w-[75ch] font-bold">
            {s.verdict}
          </p>
          <CheckList checks={s.checks} label="Checks for Config" />
          {s.channel && s.policyOk === false && s.neededPolicy ? (
            <PolicyFix service="config" bucket={s.channel.bucket} prefix={s.channel.prefix ?? ""} needed={s.neededPolicy} title="The bucket policy doesn't let Config deliver" />
          ) : null}
        </div>
      ) : null}
    </ListPage>
  );
}
