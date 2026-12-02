"use client";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { useSourceTriggers } from "../hooks/use-lambda";
import type { TSourceTrigger } from "../types";
import { FunctionLink } from "./parts";

/** On a queue's page: the functions its messages go to. Shown only when there are some. */
export function QueueTriggersPanel({ arn }: { arn: string }) {
  const query = useSourceTriggers(arn);
  const triggers = query.data?.triggers ?? [];
  if (!triggers.length) return null;
  return (
    <ConsoleContainer title="Lambda triggers" description="Its messages go to these functions, which delete what they handled.">
      <SimpleTable<TSourceTrigger>
        rows={triggers}
        keyOf={(t) => t.uuid}
        empty=""
        columns={[
          { header: "Function", cell: (t) => <FunctionLink name={t.functionName} /> },
          { header: "State", cell: (t) => <StatusIndicator type={t.state === "Enabled" ? "success" : "stopped"}>{t.state ?? "-"}</StatusIndicator> },
          { header: "Batch size", cell: (t) => <span className="num">{t.batchSize ?? "-"}</span> },
        ]}
      />
    </ConsoleContainer>
  );
}
