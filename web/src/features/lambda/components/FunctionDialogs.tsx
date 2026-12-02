"use client";

import { useRouter } from "next/navigation";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { FormDialog } from "@/components/console/FormDialog";
import { pluralize } from "@/lib/format";

import { useDeleteFunction } from "../hooks/use-lambda";
import { useUploadCode } from "../hooks/use-upload-code";
import type { TFunctionDetails } from "../types";
import { ZipSourceFields } from "./parts";

export function UploadCodeDialog({ fn, onClose }: { fn: TFunctionDetails; onClose: () => void }) {
  const { code, pending, error, submit } = useUploadCode(fn.name, onClose);
  return (
    <FormDialog
      title="Upload new zip"
      description={`It replaces the code of ${fn.name}. The handler stays ${fn.handler ?? "as it is"}.`}
      submitLabel={pending ? "Uploading…" : "Upload"}
      pending={pending}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onClose={onClose}
    >
      <ZipSourceFields code={code} idPrefix="code" />
      {error ? (
        <ConsoleAlert type="error" title="The code wasn't replaced">
          {error}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}

/** What triggers the function stays, and would fail: the dialog says so. */
export function DeleteFunctionDialog({ fn, open, onOpenChange }: { fn: TFunctionDetails; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const remove = useDeleteFunction(fn.name);
  const left = [
    fn.mappings.length ? pluralize(fn.mappings.length, "queue or stream trigger", "queue or stream triggers") : null,
    fn.rules.length ? pluralize(fn.rules.length, "EventBridge rule", "EventBridge rules") : null,
  ].filter(Boolean);
  return (
    <ConfirmDeleteDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${fn.name}?`}
      description={
        <span className="flex flex-col gap-2">
          <span>Its code and settings are deleted. Its log stays in CloudWatch Logs.</span>
          {left.length ? (
            <span className="font-bold">
              {left.join(" and ")} still point to it. They stay, and what they send will fail.
            </span>
          ) : null}
          {remove.isError ? <span className="text-negative">{remove.error.message}</span> : null}
        </span>
      }
      confirmText={fn.name}
      pending={remove.isPending}
      onConfirm={() => remove.mutate(undefined, { onSuccess: () => router.push("/lambda/functions") })}
    />
  );
}
