"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { FormDialog } from "@/components/console/FormDialog";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { RadioRow } from "@/components/console/RadioRow";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Refused } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { useBuckets } from "@/features/s3/hooks/use-buckets";
import { errorMessage } from "@/lib/form-errors";

import { useDeleteTrail, useLogging, useSelectors, useTrail } from "../hooks/use-cloudtrail";
import { bucketHref, READ_WRITE_LABELS, TRAILS_HREF } from "../lib/cloudtrail";
import { READ_WRITE, selectorsSchema } from "../schemas/cloudtrail-schemas";
import type { TFileRecord, TReadWrite, TTrail, TTrailFile } from "../types";
import { CheckList, linkClass, Logging, mono, none, Result, ROOT, stamp, Toggle, TrailNotice } from "./parts";
import { PolicyFix } from "./PolicyFix";
import { TrailDialog } from "./TrailDialog";

function DeliveryPanel({ trail }: { trail: TTrail }) {
  return (
    <ConsoleContainer title="Is it delivering?" description="Read from the trail's status, its bucket and the bucket's policy.">
      <div className="flex flex-col gap-3">
        <p aria-label="Verdict" className="max-w-[75ch] font-bold">
          {trail.verdict}
        </p>
        <CheckList checks={trail.checks} label="Checks for this trail" />
        {trail.bucketExists && !trail.policyOk ? (
          <PolicyFix service="cloudtrail" bucket={trail.bucket} prefix={trail.prefix ?? ""} needed={trail.neededPolicy} title="The bucket policy doesn't let CloudTrail deliver" />
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

function SelectorsDialog({ trail, onClose }: { trail: TTrail; onClose: () => void }) {
  const save = useSelectors();
  const f = useDialogSave(save, "CloudTrail refused the event selectors");
  const buckets = useBuckets();
  const first = trail.selectors[0];
  const [readWrite, setReadWrite] = useState<TReadWrite>(first?.readWrite ?? "All");
  const [management, setManagement] = useState(first?.management ?? true);
  const [data, setData] = useState<string[]>(trail.selectors.flatMap((s) => s.dataBuckets));
  const names = (buckets.data?.buckets ?? []).map((b) => b.name);
  return (
    <FormDialog
      title={`Events ${trail.name} records`}
      description="Management events are calls that create, change or read configuration. Data events are S3 object reads and writes: many, and only in trails."
      submitLabel="Save"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(selectorsSchema, { name: trail.name, readWrite, management, dataBuckets: data }, { toast: () => `Event selectors of ${trail.name} saved`, then: onClose });
      }}
    >
      <Refused problem={f.problem ?? f.issues.management ?? null} title="Not saved" />
      <Field>
        <FieldLabel>Calls</FieldLabel>
        <RadioRow<TReadWrite> label="Calls" value={readWrite} onChange={setReadWrite} options={READ_WRITE.map((v) => ({ value: v, label: READ_WRITE_LABELS[v] }))} />
      </Field>
      <Toggle checked={management} onChange={setManagement} label="Management events" hint="CreateBucket, PutBucketPolicy, CreateQueue and every other configuration call." />
      <Field>
        <FieldLabel>S3 data events</FieldLabel>
        {names.length ? (
          <div role="group" aria-label="Buckets whose object calls it records" className="flex flex-col gap-1.5">
            {names.map((b) => (
              <Toggle key={b} checked={data.includes(b)} onChange={(on) => setData(on ? [...data, b] : data.filter((x) => x !== b))} label={b} />
            ))}
          </div>
        ) : (
          <p className="text-sm">No buckets.</p>
        )}
        <FieldDescription>GetObject, PutObject and DeleteObject on these buckets. Never in event history.</FieldDescription>
      </Field>
    </FormDialog>
  );
}

function EventsPanel({ trail }: { trail: TTrail }) {
  const [editing, setEditing] = useState(false);
  return (
    <ConsoleContainer title="Events it records" actions={<ConsoleButton onClick={() => setEditing(true)}>Edit</ConsoleButton>}>
      {trail.selectors.length ? (
        <SimpleTable
          rows={trail.selectors.map((s, i) => ({ ...s, i }))}
          keyOf={(s) => String(s.i)}
          empty=""
          columns={[
            { header: "Calls", cell: (s) => READ_WRITE_LABELS[s.readWrite] },
            { header: "Management events", cell: (s) => (s.management ? "Yes" : "No") },
            { header: "S3 data events", cell: (s) => (s.dataBuckets.length ? s.dataBuckets.join(", ") : none) },
            { header: "Other data events", cell: (s) => (s.otherData.length ? s.otherData.join("; ") : none) },
          ]}
        />
      ) : (
        <p className="text-sm">Every management event, reads and writes (the default).</p>
      )}
      {trail.advancedSelectors ? <JsonBlock text={trail.advancedSelectors} label="Advanced event selectors" /> : null}
      {editing ? <SelectorsDialog trail={trail} onClose={() => setEditing(false)} /> : null}
    </ConsoleContainer>
  );
}

function FilesPanel({ trail }: { trail: TTrail }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = trail.files.find((f) => f.key === open) ?? null;
  return (
    <ConsoleContainer
      title="Newest log files"
      counter={`(${trail.files.length})`}
      description={`The newest files under ${trail.prefix ? `${trail.prefix}/` : ""}AWSLogs/ in ${trail.bucket}, with the calls each holds. The emulator writes a file within seconds of a call.`}
    >
      <div className="flex flex-col gap-3">
        <SimpleTable<TTrailFile>
          rows={trail.files}
          keyOf={(f) => f.key}
          empty={trail.bucketExists ? "No log files yet." : "The bucket doesn't exist."}
          columns={[
            { header: "File", cell: (f) => <span className="font-mono text-[13px] break-all">{f.key.split("/").pop()}</span> },
            { header: "Delivered", cell: (f) => stamp(f.modified) },
            { header: "Calls", numeric: true, cell: (f) => <span className="num">{f.records.length}</span> },
            { header: "Bytes", numeric: true, cell: (f) => <span className="num">{f.size.toLocaleString("en-US")}</span> },
            {
              header: "Actions",
              cell: (f) => (
                <RowAction label={`Show the calls in ${f.key.split("/").pop()}`} onClick={() => setOpen(open === f.key ? null : f.key)}>
                  {open === f.key ? "Hide" : "Show"}
                </RowAction>
              ),
            },
          ]}
        />
        {shown ? (
          <div aria-label="Calls in the file" className="flex flex-col gap-2 border-t border-border pt-3">
            <p className="font-mono text-[13px] break-all">{shown.key}</p>
            <SimpleTable<TFileRecord & { i: number }>
              rows={shown.records.map((r, i) => ({ ...r, i }))}
              keyOf={(r) => String(r.i)}
              empty="The file holds no records."
              columns={[
                { header: "Time", cell: (r) => stamp(r.time) },
                { header: "Event name", cell: (r) => mono(r.name) },
                { header: "Service", cell: (r) => r.service },
                { header: "User", cell: (r) => <span className="break-all">{r.user}</span> },
                { header: "Category", cell: (r) => r.category },
                { header: "Result", cell: (r) => <Result error={r.error} /> },
              ]}
            />
          </div>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

function DetailsPanel({ trail }: { trail: TTrail }) {
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "Status", value: <Logging on={trail.logging} /> },
          {
            label: "Bucket",
            value: (
              <Link href={bucketHref(trail.bucket)} className={linkClass}>
                {trail.bucket}
              </Link>
            ),
          },
          { label: "Key prefix", value: trail.prefix ? mono(trail.prefix) : none },
          { label: "Regions", value: trail.multiRegion ? "All regions" : trail.homeRegion },
          { label: "Home region", value: trail.homeRegion },
          { label: "Global service events", value: trail.globalEvents ? "Included" : "Left out" },
          { label: "Log file validation", value: trail.validation ? "On (no digest files in the emulator)" : "Off" },
          { label: "Logging since", value: trail.logging ? stamp(trail.startTime) : none },
          { label: "Stopped at", value: stamp(trail.stopTime) },
          { label: "Last delivery", value: stamp(trail.latestDelivery) },
          { label: "Objects in the bucket", value: <span className="num">{trail.objectCount.toLocaleString("en-US")} of 1,000</span> },
          { label: "ARN", value: mono(trail.arn) },
        ]}
      />
      {trail.policy ? (
        <div className="mt-4 flex flex-col gap-2">
          <p className="text-sm font-bold">The bucket&apos;s policy</p>
          <JsonBlock text={trail.policy} label="Bucket policy" />
        </div>
      ) : null}
    </ConsoleContainer>
  );
}

export function TrailScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useTrail(name);
  const remove = useDeleteTrail();
  const logging = useLogging();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const t = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Trails"
      sectionHref={TRAILS_HREF}
      name={t?.name ?? name}
      noun="trail"
      missingCode="TRAIL_NOT_FOUND"
      notice={<TrailNotice />}
      query={query}
      actions={
        t ? (
          <>
            <ConsoleButton onClick={() => setDialog("delete")}>Delete</ConsoleButton>
            <ConsoleButton onClick={() => setDialog("edit")}>Edit</ConsoleButton>
            <ConsoleButton
              variant="primary"
              disabled={logging.isPending}
              onClick={() =>
                logging.mutate(
                  { name: t.name, on: !t.logging },
                  {
                    onSuccess: () => toast.success(t.logging ? `Trail ${t.name} stopped logging` : `Trail ${t.name} is logging`),
                    onError: (e) => toast.error(errorMessage(e, "CloudTrail refused")),
                  },
                )
              }
            >
              {t.logging ? "Stop logging" : "Start logging"}
            </ConsoleButton>
          </>
        ) : null
      }
    >
      {t ? (
        <>
          <DeliveryPanel trail={t} />
          <EventsPanel trail={t} />
          <FilesPanel trail={t} />
          <DetailsPanel trail={t} />
          <PairsPanel title="Tags" pairs={t.tags} empty="No tags." />
          {dialog === "edit" ? <TrailDialog trail={t} onClose={() => setDialog(null)} onSaved={() => undefined} /> : null}
          <ConfirmDeleteDialog
            open={dialog === "delete"}
            title={`Delete trail ${t.name}?`}
            description="It stops delivering. Its files stay in the bucket, and event history isn't affected."
            confirmText={t.name}
            pending={remove.isPending}
            onOpenChange={(open) => setDialog(open ? "delete" : null)}
            onConfirm={() =>
              remove.mutate(t.name, {
                onSuccess: () => {
                  toast.success(`Trail ${t.name} deleted`);
                  router.push(TRAILS_HREF);
                },
                onError: (e) => toast.error(errorMessage(e, "CloudTrail refused to delete the trail")),
              })
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
