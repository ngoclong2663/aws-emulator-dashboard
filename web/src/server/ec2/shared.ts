import "server-only";

import { DescribeInstanceTypesCommand } from "@aws-sdk/client-ec2";

import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

/** User data and console output travel as Base64. */
export const decode = (text: string | undefined) => (text ? Buffer.from(text, "base64").toString("utf8") : null);
export const encode = (text: string) => Buffer.from(text, "utf8").toString("base64");

export const fieldError = (field: string, message: string) => new ApiError(400, "VALIDATION_FAILED", message, { fields: { [field]: [message] } });

/** Turns EC2's "no such thing" into an error on the form field. */
export async function orField<TResult>(call: Promise<TResult>, errorPrefix: string, field: string, message: string): Promise<TResult> {
  try {
    return await call;
  } catch (err) {
    if ((err as { name?: string }).name?.startsWith(errorPrefix)) throw fieldError(field, message);
    throw err;
  }
}

/** What an instance type can run, or an error on the form field when there is no such type. */
export async function architecturesOf(instanceType: string): Promise<string[]> {
  const { ec2 } = await getClients();
  const out = await orField(
    ec2.send(new DescribeInstanceTypesCommand({ InstanceTypes: [instanceType as never] })),
    "InvalidInstanceType",
    "instanceType",
    "The instance type does not exist",
  );
  return out.InstanceTypes?.[0]?.ProcessorInfo?.SupportedArchitectures ?? [];
}

export function assertArchitecture(supported: string[], architecture: string | undefined, what: string): void {
  if (!architecture || supported.includes(architecture)) return;
  throw fieldError("instanceType", `This type runs ${supported.join(" or ")} images, and ${what} is ${architecture}`);
}
