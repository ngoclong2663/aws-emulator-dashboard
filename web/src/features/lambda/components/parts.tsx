"use client";

import { useEffect } from "react";
import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useBuckets } from "@/features/s3/hooks/use-buckets";

import type { TZipSource, TZipSourceState } from "../hooks/use-zip-source";
import { RUNTIME_LABELS } from "../schemas/lambda-schemas";

export const ROOT = { label: "Lambda", href: "/lambda/functions" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const functionHref = (name: string) => `/lambda/functions/view?name=${encodeURIComponent(name)}`;

export const LambdaNotice = () => (
  <ConsoleAlert>
    <span className="block max-w-[80ch]">
      AWS Emulator runs only Node.js and Python functions, and they reach only the emulator&apos;s AWS services: not the internet, a database or your machine. Test other
      functions outside it, with their AWS calls going to the emulator.
    </span>
  </ConsoleAlert>
);

export const FunctionLink = ({ name }: { name: string }) => (
  <Link href={functionHref(name)} className={linkClass}>
    {name}
  </Link>
);

/** "python3.13" → "Python 3.13", and whether the emulator can run it. */
export function RuntimeText({ runtime, runnable }: { runtime: string | null; runnable: boolean }) {
  const label = runtime ? (RUNTIME_LABELS[runtime as keyof typeof RUNTIME_LABELS] ?? runtime) : "Container image";
  return (
    <span className="flex flex-col">
      <span>{label}</span>
      {runnable ? null : <StatusIndicator type="warning">Can&apos;t run in this emulator</StatusIndicator>}
    </span>
  );
}

const SOURCES: { value: TZipSource; label: string; hint: string }[] = [
  { value: "upload", label: "Upload a zip", hint: "At most 12 MB" },
  { value: "s3", label: "A zip in S3", hint: "Up to the bucket's 64 MB" },
];

/** A zip from this computer, or one in a bucket. */
export function ZipSourceFields({ code, idPrefix }: { code: TZipSourceState; idPrefix: string }) {
  const buckets = useBuckets();
  const names = (buckets.data?.buckets ?? []).map((b) => b.name);
  const { bucket, setBucket } = code;
  // The first bucket is chosen once the list is there.
  useEffect(() => {
    if (!bucket && names[0]) setBucket(names[0]);
  }, [bucket, names, setBucket]);
  return (
    <div className="flex flex-col gap-4">
      <RadioRow label="Code" value={code.source} options={SOURCES} onChange={code.setSource} />
      {code.source === "upload" ? (
        <Field data-invalid={Boolean(code.error)}>
          <FieldLabel htmlFor={`${idPrefix}-zip`}>Zip</FieldLabel>
          <Input id={`${idPrefix}-zip`} type="file" accept=".zip,application/zip" onChange={(e) => code.setFile(e.target.files?.[0] ?? null)} />
          <FieldDescription>The handler&apos;s file must be in it, at the path the handler names.</FieldDescription>
          <FieldError errors={code.error ? [{ message: code.error }] : []} />
        </Field>
      ) : (
        <>
          <Field>
            <FieldLabel>Bucket</FieldLabel>
            {names.length ? (
              <ConsoleSelect label="Bucket" value={bucket || names[0]} onChange={setBucket} options={names.map((n) => ({ value: n, label: n }))} />
            ) : (
              <p className="text-counter">{buckets.isPending ? "Reading buckets…" : "No buckets. Create one in S3 and upload the zip to it."}</p>
            )}
          </Field>
          <Field data-invalid={Boolean(code.error)}>
            <FieldLabel htmlFor={`${idPrefix}-key`}>Key</FieldLabel>
            <Input id={`${idPrefix}-key`} autoComplete="off" spellCheck={false} placeholder="builds/function.zip" value={code.key} onChange={(e) => code.setKey(e.target.value)} />
            <FieldError errors={code.error ? [{ message: code.error }] : []} />
          </Field>
        </>
      )}
    </div>
  );
}
