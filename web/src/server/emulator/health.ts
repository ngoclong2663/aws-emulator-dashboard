import "server-only";

import { request } from "node:https";

import { GetCallerIdentityCommand } from "@aws-sdk/client-sts";

import type { TEmulatorHealth } from "@/features/emulator/types";
import { toApiError } from "@/server/http/api-error";

import { getClients } from "./clients";
import { getEmulatorConfig } from "./config";

function pingHealth(endpoint: string, ca: Buffer): Promise<boolean> {
  return new Promise((resolve) => {
    const req = request(`${endpoint}/__admin/health`, { ca, timeout: 1_500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
    req.end();
  });
}

/** Checks the emulator: files present, health endpoint up, credentials accepted (STS). */
export async function checkEmulatorHealth(): Promise<TEmulatorHealth> {
  const config = getEmulatorConfig();
  const base = {
    endpoint: config.endpoint,
    region: config.region,
    filesDir: config.filesDir,
    checkedAt: new Date().toISOString(),
  };

  let clients;
  try {
    clients = await getClients();
  } catch {
    return { ...base, status: "not_running", accountId: null, arn: null, message: "No emulator files found" };
  }

  const healthy = await pingHealth(config.endpoint, clients.ca);
  if (!healthy) {
    return { ...base, status: "not_running", accountId: null, arn: null, message: "The health check did not answer" };
  }

  try {
    const identity = await clients.sts.send(new GetCallerIdentityCommand({}));
    return {
      ...base,
      status: "connected",
      accountId: identity.Account ?? null,
      arn: identity.Arn ?? null,
      message: null,
    };
  } catch (err) {
    const apiError = toApiError(err);
    return { ...base, status: "auth_error", accountId: null, arn: null, message: apiError.message };
  }
}
