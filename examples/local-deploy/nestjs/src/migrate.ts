// Runs `prisma migrate deploy` with the URL made from SSM and the secret.
import { spawnSync } from "node:child_process";

import { databaseUrl, loadSettings } from "./config";

void loadSettings().then((settings) => {
  const run = spawnSync("node_modules/.bin/prisma", ["migrate", "deploy"], { stdio: "inherit", env: { ...process.env, DATABASE_URL: databaseUrl(settings) } });
  process.exit(run.status ?? 1);
});
