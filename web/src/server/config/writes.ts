import "server-only";

import {
  DeleteConfigRuleCommand,
  PutConfigRuleCommand,
  PutConfigurationRecorderCommand,
  PutDeliveryChannelCommand,
  StartConfigRulesEvaluationCommand,
  StartConfigurationRecorderCommand,
  StopConfigurationRecorderCommand,
} from "@aws-sdk/client-config-service";

import { ruleOf } from "@/features/config/lib/rules";
import type { TEvaluateBody, TRuleBody, TSetupBody } from "@/features/config/schemas/config-schemas";
import { withPolicyDetails } from "@/server/cloudtrail/writes";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { config } from "./shared";
import { channelOf, recorderOf } from "./status";

/** The recorder (every supported type) and its delivery channel, then start it. */
export async function putSetup(b: TSetupBody): Promise<void> {
  const { configservice } = await getClients();
  const [recorder, channel] = await Promise.all([recorderOf(), channelOf()]);
  const name = recorder?.name ?? "default";
  await config(() => configservice.send(new PutConfigurationRecorderCommand({ ConfigurationRecorder: { name, roleARN: b.roleArn, recordingGroup: { allSupported: true, includeGlobalResourceTypes: false } } })));
  await withPolicyDetails("config", b.bucket, b.prefix, () =>
    config(() => configservice.send(new PutDeliveryChannelCommand({ DeliveryChannel: { name: channel?.name ?? "default", s3BucketName: b.bucket, s3KeyPrefix: b.prefix || undefined } }))),
  );
  if (b.start) await config(() => configservice.send(new StartConfigurationRecorderCommand({ ConfigurationRecorderName: name })));
}

export async function setRecording(on: boolean): Promise<void> {
  const { configservice } = await getClients();
  const recorder = await recorderOf();
  if (!recorder) throw new ApiError(404, "RECORDER_NOT_FOUND", "There is no configuration recorder");
  const ConfigurationRecorderName = recorder.name;
  await config(() => configservice.send(on ? new StartConfigurationRecorderCommand({ ConfigurationRecorderName }) : new StopConfigurationRecorderCommand({ ConfigurationRecorderName })));
}

export async function putRule(b: TRuleBody): Promise<{ name: string }> {
  const { configservice } = await getClients();
  const rule = ruleOf(b.identifier);
  const types = b.types.length ? b.types : (rule?.types ?? []);
  const params = Object.fromEntries(Object.entries(b.params).filter(([, v]) => v !== ""));
  await config(() =>
    configservice.send(
      new PutConfigRuleCommand({
        ConfigRule: {
          ConfigRuleName: b.name,
          Description: rule?.description,
          Source: { Owner: "AWS", SourceIdentifier: b.identifier },
          Scope: types.length ? { ComplianceResourceTypes: types } : undefined,
          InputParameters: Object.keys(params).length ? JSON.stringify(params) : undefined,
        },
      }),
    ),
  );
  return { name: b.name };
}

export async function deleteRule(name: string): Promise<void> {
  const { configservice } = await getClients();
  await config(() => configservice.send(new DeleteConfigRuleCommand({ ConfigRuleName: name })));
}

export async function evaluateRules(b: TEvaluateBody): Promise<void> {
  const { configservice } = await getClients();
  await config(() => configservice.send(new StartConfigRulesEvaluationCommand({ ConfigRuleNames: b.names })));
}
