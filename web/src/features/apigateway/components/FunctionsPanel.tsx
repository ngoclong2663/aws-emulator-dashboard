"use client";

import { toast } from "sonner";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { errorMessage } from "@/lib/form-errors";

import { useAllowFunction } from "../hooks/use-apigateway";
import type { TFunctionAccess } from "../types";
import { FunctionLink, mono } from "./parts";

/** The functions an API calls, whether each lets API Gateway call it, and a fix when not. */
export function FunctionsPanel({ apiId, functions }: { apiId: string; functions: TFunctionAccess[] }) {
  const allow = useAllowFunction();
  return (
    <ConsoleContainer
      title="Functions it calls"
      counter={`(${functions.length})`}
      description="A function's resource policy must let apigateway.amazonaws.com call it for this API; without it, callers get 500 Internal Server Error."
    >
      <SimpleTable<TFunctionAccess>
        rows={functions}
        keyOf={(f) => f.name}
        empty="No integration or authorizer calls a Lambda function."
        columns={[
          { header: "Function", cell: (f) => (f.exists ? <FunctionLink name={f.name} /> : mono(f.name)) },
          {
            header: "API Gateway may call it",
            cell: (f) =>
              !f.exists ? (
                <StatusIndicator type="error">The function doesn&apos;t exist</StatusIndicator>
              ) : f.allowedBy ? (
                <StatusIndicator type="success">Yes: statement {f.allowedBy}</StatusIndicator>
              ) : (
                <StatusIndicator type="error">No: calls get 500</StatusIndicator>
              ),
          },
          { header: "Source ARN to allow", cell: (f) => mono(f.sourceArn) },
          {
            header: "Actions",
            cell: (f) =>
              f.exists && !f.allowedBy ? (
                <RowAction
                  label={`Allow API Gateway to call it: ${f.name}`}
                  disabled={allow.isPending}
                  onClick={() =>
                    allow.mutate(
                      { id: apiId, functionName: f.name },
                      {
                        onSuccess: (r) => toast.success(`${f.name} now lets API Gateway call it (statement ${r.statementId})`),
                        onError: (e) => toast.error(errorMessage(e, "Lambda refused the permission")),
                      },
                    )
                  }
                >
                  Allow API Gateway to call it
                </RowAction>
              ) : null,
          },
        ]}
      />
    </ConsoleContainer>
  );
}
