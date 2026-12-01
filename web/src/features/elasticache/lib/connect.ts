import type { TCacheDetails } from "../types";

/**
 * A ready command, or null when nothing answers. The endpoint is inside the emulator's container.
 * Passwords are asked for, never part of it.
 */
export function connectCommand(c: TCacheDetails, emulatorPort: string): string | null {
  const endpoint = c.primary ?? c.configuration;
  if (!endpoint?.served || c.status !== "available") return null;
  return [
    `docker run --rm -it --network container:aws-emulator-${emulatorPort}`,
    ...(c.tls ? [`-v ~/.aws/emulator/${emulatorPort}/ca.pem:/ca.pem:ro`] : []),
    "redis:7-alpine redis-cli",
    ...(c.clusterMode ? ["-c"] : []),
    `-h ${endpoint.address} -p ${endpoint.port}`,
    ...(c.tls ? ["--tls --cacert /ca.pem"] : []),
    ...(c.auth === "users" ? ["--user USER"] : []),
    ...(c.auth === "none" ? [] : ["--askpass"]),
  ].join(" ");
}

/** Why nothing answers, or null. */
export function silence(c: TCacheDetails): string | null {
  if (c.status !== "available" || (c.primary ?? c.configuration)?.served) return null;
  if (c.engine === "memcached") return "AWS Emulator doesn't serve Memcached: the endpoint is only a name. Use a Memcached container for your app.";
  return "AWS Emulator gave this cache no port, so its endpoint is only a name. Its port range is used up: delete another cache, database or load balancer, then create this one again.";
}
