import type { TInstanceDetails } from "../types";

/**
 * A ready command, or null. The port is inside the emulator's container: whatever address the emulator names, the container's own works.
 * MySQL databases answer the MariaDB client too (measured).
 */
export function connectCommand(db: TInstanceDetails, emulatorPort: string): string | null {
  if (db.port === null || db.status !== "available") return null;
  const run = `docker run --rm -it --network container:aws-emulator-${emulatorPort}`;
  if (db.engine === "postgres") return `${run} postgres:17 psql "host=127.0.0.1 port=${db.port} user=${db.username} dbname=${db.databaseName ?? "postgres"}"`;
  if (db.engine === "mysql" || db.engine === "mariadb") return `${run} mariadb:11 mariadb --skip-ssl -h 127.0.0.1 -P ${db.port} -u ${db.username} -p ${db.databaseName ?? ""}`.trim();
  return null;
}
