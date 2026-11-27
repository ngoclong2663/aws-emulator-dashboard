export type TEmulatorStatus = "connected" | "not_running" | "auth_error";

export type TEmulatorHealth = {
  status: TEmulatorStatus;
  endpoint: string;
  region: string;
  filesDir: string;
  accountId: string | null;
  arn: string | null;
  message: string | null;
  checkedAt: string;
};
