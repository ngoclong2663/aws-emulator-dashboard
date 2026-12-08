import "server-only";

import { CreateStateMachineCommand, DeleteStateMachineCommand, type LoggingConfiguration, UpdateStateMachineCommand, ValidateStateMachineDefinitionCommand } from "@aws-sdk/client-sfn";

import type { TMachineBody } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { states } from "./shared";

function loggingOf(b: TMachineBody, region: string, account: string): LoggingConfiguration {
  if (b.logLevel === "OFF" || !b.logGroup) return { level: "OFF", includeExecutionData: false };
  return {
    level: b.logLevel,
    includeExecutionData: b.includeExecutionData,
    destinations: [{ cloudWatchLogsLogGroup: { logGroupArn: `arn:aws:logs:${region}:${account}:log-group:${b.logGroup}:*` } }],
  };
}

/** Checks the definition with Step Functions' validator, then creates or updates the state machine. */
export async function putMachine(b: TMachineBody): Promise<{ arn: string }> {
  const { sfn, config } = await getClients();
  const v = await states(() => sfn.send(new ValidateStateMachineDefinitionCommand({ definition: b.definition, type: b.type })));
  if (v.result === "FAIL") {
    const diagnostics = (v.diagnostics ?? []).map((d) => ({ severity: d.severity ?? "ERROR", code: d.code ?? "", message: d.message ?? "", location: d.location ?? "" }));
    throw new ApiError(400, "INVALID_DEFINITION", diagnostics[0]?.message || "The definition isn't valid", { diagnostics });
  }
  const account = /^arn:aws:iam::(\d{12}):/.exec(b.roleArn)?.[1] ?? "000000000000";
  const loggingConfiguration = loggingOf(b, config.region, account);
  if (b.arn) {
    const arn = b.arn;
    await states(() => sfn.send(new UpdateStateMachineCommand({ stateMachineArn: arn, definition: b.definition, roleArn: b.roleArn, loggingConfiguration })));
    return { arn };
  }
  const r = await states(() => sfn.send(new CreateStateMachineCommand({ name: b.name, type: b.type, definition: b.definition, roleArn: b.roleArn, loggingConfiguration })));
  return { arn: r.stateMachineArn ?? "" };
}

export async function deleteMachine(arn: string): Promise<void> {
  const { sfn } = await getClients();
  await states(() => sfn.send(new DeleteStateMachineCommand({ stateMachineArn: arn })));
}
