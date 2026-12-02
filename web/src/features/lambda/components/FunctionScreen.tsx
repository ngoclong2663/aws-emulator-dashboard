"use client";

import { useState } from "react";
import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { formatBytesText } from "@/lib/format";

import { useFunction } from "../hooks/use-lambda";
import type { TFunctionDetails } from "../types";
import { DeleteFunctionDialog, UploadCodeDialog } from "./FunctionDialogs";
import { EnvironmentPanel, LogPanel, PermissionsPanel, TestPanel, TriggersPanel } from "./FunctionPanels";
import { modifiedText } from "./FunctionsScreen";
import { LambdaNotice, linkClass, ROOT, RuntimeText } from "./parts";

const STATE_TYPE: Record<string, "success" | "pending" | "error" | "stopped"> = { Active: "success", Pending: "pending", Failed: "error", Inactive: "stopped" };

/** What is going on with it right now, if anything. */
function StateAlert({ fn }: { fn: TFunctionDetails }) {
  if (fn.state === "Failed") return <ConsoleAlert type="error" title="It failed">{fn.stateReason ?? "The emulator gave no reason."}</ConsoleAlert>;
  if (fn.state === "Pending") return <ConsoleAlert title="Being created">This page follows it until it is ready.</ConsoleAlert>;
  if (fn.lastUpdateStatus === "InProgress") return <ConsoleAlert title="The new code is being deployed">The next call runs it once this is done.</ConsoleAlert>;
  return null;
}

export function FunctionScreen({ name }: { name: string }) {
  const query = useFunction(name);
  const fn = query.data;
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const roleName = fn?.role?.split("/").pop() ?? "";
  return (
    <DetailPage
      root={ROOT}
      section="Functions"
      sectionHref="/lambda/functions"
      name={name || "Function"}
      noun="function"
      missingCode="FUNCTION_NOT_FOUND"
      notice={<LambdaNotice />}
      query={query}
      actions={
        fn ? (
          <>
            <ConsoleButton onClick={() => setDeleting(true)}>Delete</ConsoleButton>
            <ConsoleButton variant="primary" disabled={fn.packageType !== "Zip"} onClick={() => setUploading(true)}>
              Upload new zip
            </ConsoleButton>
          </>
        ) : null
      }
    >
      {fn ? (
        <>
          <StateAlert fn={fn} />
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "State", value: <StatusIndicator type={STATE_TYPE[fn.state ?? ""] ?? "stopped"}>{fn.state ?? "-"}</StatusIndicator> },
                { label: "Runtime", value: <RuntimeText runtime={fn.runtime} runnable={fn.runnable} /> },
                { label: "Handler", value: <span className="font-mono text-[13px] break-all">{fn.handler ?? "-"}</span> },
                { label: "Memory", value: <span className="num">{fn.memoryMb} MB</span> },
                { label: "Timeout", value: <span className="num">{fn.timeoutSeconds} s</span> },
                { label: "Code size", value: <span className="num">{formatBytesText(fn.codeSize)}</span> },
                { label: "Architecture", value: fn.architectures.join(", ") || "-" },
                { label: "Last modified", value: <span className="num">{modifiedText(fn.lastModified)}</span> },
                { label: "Description", value: fn.description ?? "-" },
                {
                  label: "Execution role",
                  value: roleName ? (
                    <Link href={`/iam/roles/${encodeURIComponent(roleName)}`} className={linkClass}>
                      {roleName}
                    </Link>
                  ) : (
                    "-"
                  ),
                },
                { label: "ARN", value: <CopyText value={fn.arn} label="function ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <TestPanel fn={fn} />
          <TriggersPanel fn={fn} />
          <PermissionsPanel fn={fn} />
          <EnvironmentPanel fn={fn} />
          <LogPanel fn={fn} />
          {uploading ? <UploadCodeDialog fn={fn} onClose={() => setUploading(false)} /> : null}
          <DeleteFunctionDialog fn={fn} open={deleting} onOpenChange={setDeleting} />
        </>
      ) : null}
    </DetailPage>
  );
}
