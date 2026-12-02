// Settings, read as on AWS: SSM parameters under APP_CONFIG_PREFIX, and the database password from the secret they name.
// Locally, AWS_ENDPOINT_URL, NODE_EXTRA_CA_CERTS and AWS_SHARED_CREDENTIALS_FILE point the SDK at the emulator.
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { paginateGetParametersByPath, SSMClient } from "@aws-sdk/client-ssm";

// Each sample has its own schema in the shared database, so that switching stacks keeps their tables apart.
export const SCHEMA = "nestjs";

export type Settings = { dbHost: string; dbPort: string; dbName: string; dbUser: string; dbPassword: string; cacheUrl: string };

export async function loadSettings(): Promise<Settings> {
  const prefix = (process.env.APP_CONFIG_PREFIX ?? "/tf-demo").replace(/\/$/, "");
  const params: Record<string, string> = {};
  for await (const page of paginateGetParametersByPath({ client: new SSMClient({}) }, { Path: prefix, Recursive: true })) {
    for (const p of page.Parameters ?? []) params[(p.Name ?? "").slice(prefix.length + 1)] = p.Value ?? "";
  }
  const out = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: params["db/secret-arn"] }));
  const secret = JSON.parse(out.SecretString ?? "{}") as { username: string; password: string };
  return { dbHost: params["db/host"], dbPort: params["db/port"], dbName: params["db/name"], dbUser: secret.username, dbPassword: secret.password, cacheUrl: params["cache/url"] };
}

export const databaseUrl = (s: Settings) =>
  `postgresql://${encodeURIComponent(s.dbUser)}:${encodeURIComponent(s.dbPassword)}@${s.dbHost}:${s.dbPort}/${s.dbName}?schema=${SCHEMA}`;

/** What may be shown: no password. */
export const publicSettings = (s: Settings) => ({ db: `${s.dbHost}:${s.dbPort}/${s.dbName}`, db_user: s.dbUser, cache: s.cacheUrl });
