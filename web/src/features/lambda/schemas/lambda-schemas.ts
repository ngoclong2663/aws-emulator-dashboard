import { z } from "zod";

/** The runtimes the emulator runs (measured). Others are created, then refused at the first call. */
export const RUNTIMES = ["nodejs22.x", "nodejs20.x", "python3.13", "python3.12"] as const;

export const RUNTIME_LABELS: Record<(typeof RUNTIMES)[number], string> = {
  "nodejs22.x": "Node.js 22",
  "nodejs20.x": "Node.js 20",
  "python3.13": "Python 3.13",
  "python3.12": "Python 3.12",
};

/** A zip sent in the call travels base64-encoded, inside the emulator's 16 MiB request limit (measured). */
export const MAX_ZIP_BYTES = 12_000_000;
export const MAX_EVENT_BYTES = 1024 * 1024;
export const MAX_ENVIRONMENT_BYTES = 4096;

export const isFunctionName = (name: string) => /^[A-Za-z0-9_-]{1,64}$/u.test(name);
/** A letter, then at least one letter, digit or underscore, as AWS requires (the emulator accepts other names). */
export const isEnvironmentName = (name: string) => /^[A-Za-z][A-Za-z0-9_]+$/u.test(name);
export const environmentBytes = (variables: Record<string, string>) =>
  Object.entries(variables).reduce((sum, [k, v]) => sum + new TextEncoder().encode(k).length + new TextEncoder().encode(v).length, 0);

export const functionQuerySchema = z.object({ name: z.string().default("").refine(isFunctionName, "Not a function name") });
export const sourceQuerySchema = z.object({ arn: z.string().default("").refine((a) => a.startsWith("arn:") && a.length <= 2048, "Not an ARN") });

export const invokeSchema = z.object({
  event: z
    .unknown()
    .optional()
    .transform((v) => (v === undefined ? null : v))
    .refine((v) => new TextEncoder().encode(JSON.stringify(v)).length <= MAX_EVENT_BYTES, "The event is at most 1 MiB"),
});

export type TNewFunction = {
  name: string;
  runtime: string;
  handler: string;
  role: string;
  memoryMb: number;
  timeoutSeconds: number;
  description: string;
  environment: Record<string, string>;
};

export type TFieldProblem = { field: string; message: string };

function numberOf(raw: string, fallback: number, min: number, max: number): number | null {
  if (raw === "") return fallback;
  if (!/^[+-]?\d+$/u.test(raw)) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
}

/** Environment variables as JSON text: the variables, or the problem. */
export function environmentOf(raw: string): { variables: Record<string, string> } | { problem: TFieldProblem } {
  if (raw === "") return { variables: {} };
  const invalid = { problem: { field: "environment", message: "Environment variables are a JSON object of names and texts" } };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return invalid;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return invalid;
  const variables: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v !== "string") return invalid;
    if (!isEnvironmentName(k)) return { problem: { field: "environment", message: `${k} isn't a name AWS accepts: a letter, then letters, digits or underscores` } };
    variables[k] = v;
  }
  if (environmentBytes(variables) > MAX_ENVIRONMENT_BYTES) return { problem: { field: "environment", message: "Environment variables are at most 4 KB together" } };
  return { variables };
}

/** The text fields of the create form, checked in a fixed order: the first problem is reported, as the Rust API does. */
export function newFunctionOf(fields: Record<string, string>): { function: TNewFunction } | { problem: TFieldProblem } {
  const problem = (field: string, message: string) => ({ problem: { field, message } });
  const get = (k: string) => (fields[k] ?? "").trim();
  const [name, runtime, handler, role] = [get("name"), get("runtime"), get("handler"), get("role")];
  if (!isFunctionName(name)) return problem("name", "Enter 1 to 64 letters, digits, hyphens and underscores");
  if (!runtime) return problem("runtime", "Choose a runtime");
  if (!handler || new TextEncoder().encode(handler).length > 128 || /\s/u.test(handler)) return problem("handler", "Enter a handler, such as index.handler");
  if (!role.startsWith("arn:aws:iam::") || !role.includes(":role/")) return problem("role", "Choose a role");
  const memoryMb = numberOf(get("memoryMb"), 128, 128, 10_240);
  if (memoryMb === null) return problem("memoryMb", "Memory is 128 to 10,240 MB");
  const timeoutSeconds = numberOf(get("timeoutSeconds"), 3, 1, 900);
  if (timeoutSeconds === null) return problem("timeoutSeconds", "The timeout is 1 to 900 seconds");
  const description = get("description");
  if ([...description].length > 256) return problem("description", "At most 256 characters");
  const environment = environmentOf(get("environment"));
  if ("problem" in environment) return environment;
  return { function: { name, runtime, handler, role, memoryMb, timeoutSeconds, description, environment: environment.variables } };
}

/** The create form in the browser. The API checks the same fields again. */
export const createFormSchema = z.object({
  name: z.string().trim().refine(isFunctionName, "Enter 1 to 64 letters, digits, hyphens and underscores"),
  runtime: z.enum(RUNTIMES, { message: "Choose a runtime" }),
  handler: z.string().trim().min(1, "Enter a handler, such as index.handler").max(128).regex(/^\S+$/u, "Enter a handler, such as index.handler"),
  role: z.string().min(1, "Choose a role"),
  memoryMb: z.number({ message: "Memory is 128 to 10,240 MB" }).int().min(128, "Memory is 128 to 10,240 MB").max(10_240, "Memory is 128 to 10,240 MB"),
  timeoutSeconds: z.number({ message: "The timeout is 1 to 900 seconds" }).int().min(1, "The timeout is 1 to 900 seconds").max(900, "The timeout is 1 to 900 seconds"),
  description: z.string().max(256, "At most 256 characters"),
  variables: z.array(z.object({ key: z.string(), value: z.string() })),
});

/** The handler AWS's console suggests for each runtime. */
export const DEFAULT_HANDLERS: Record<(typeof RUNTIMES)[number], string> = {
  "nodejs22.x": "index.handler",
  "nodejs20.x": "index.handler",
  "python3.13": "lambda_function.lambda_handler",
  "python3.12": "lambda_function.lambda_handler",
};

export type TCreateForm = z.infer<typeof createFormSchema>;
