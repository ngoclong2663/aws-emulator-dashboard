import { z } from "zod";

const namespace = z
  .string()
  .trim()
  .min(1, "Enter a namespace")
  .max(255, "At most 255 characters")
  .regex(/^[^:]+$/, "No colons");
const metricName = z.string().trim().min(1, "Enter a metric name").max(255, "At most 255 characters");
const dimensions = z
  .array(z.object({ name: z.string().trim().min(1, "Enter a dimension name").max(255, "At most 255 characters"), value: z.string().trim().min(1, "Enter a value").max(1024, "At most 1,024 characters") }))
  .max(30, "At most 30 dimensions")
  .default([]);
const alarmName = z.string().trim().min(1, "Enter an alarm name").max(255, "At most 255 characters");
const logGroup = z
  .string()
  .trim()
  .min(1, "Enter a log group name")
  .max(512, "At most 512 characters")
  .regex(/^[.\-_/#A-Za-z0-9]+$/, "Letters, digits and . - _ / #");

export const STATS = ["Sum", "Average", "Minimum", "Maximum", "SampleCount"] as const;
export const PERIODS = [10, 30, 60, 300, 900, 3600] as const;
/** How far back a graph or a search goes. */
export const RANGES = [60, 180, 1440] as const;
export const COMPARISONS = ["GreaterThanThreshold", "GreaterThanOrEqualToThreshold", "LessThanThreshold", "LessThanOrEqualToThreshold"] as const;
export const MISSING = ["missing", "notBreaching", "breaching", "ignore"] as const;
export const RETENTION_DAYS = [1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653] as const;

const oneOf = (allowed: readonly number[], message: string) => z.number({ error: message }).refine((v) => allowed.includes(v), message);
const period = oneOf(PERIODS, "One of 10, 30, 60, 300, 900 or 3600 seconds");
const minutes = oneOf(RANGES, "One of 60, 180 or 1440 minutes").default(60);
const snsArn = z.string().regex(/^arn:aws[\w-]*:sns:[a-z0-9-]+:\d{12}:[\w-]{1,256}(\.fifo)?$/, "An SNS topic ARN");

export const metricsQuerySchema = z.object({ namespace: namespace.optional() });

export const metricDataSchema = z.object({ namespace, name: metricName, dimensions, stat: z.enum(STATS).default("Average"), period: period.default(60), minutes });
export type TMetricDataBody = z.output<typeof metricDataSchema>;

/** Test values go to your own namespaces only: AWS/… belongs to the services. */
export const putMetricSchema = z.object({
  namespace: namespace.refine((n) => !n.startsWith("AWS/"), "AWS/ namespaces belong to AWS services"),
  name: metricName,
  dimensions,
  value: z.number({ error: "Enter a number" }).finite("Enter a number"),
  unit: z.enum(["None", "Count", "Percent", "Seconds", "Milliseconds", "Bytes"]).optional(),
});
export type TPutMetricBody = z.output<typeof putMetricSchema>;

export const alarmQuerySchema = z.object({ name: alarmName });

export const alarmStateSchema = z.object({
  name: alarmName,
  state: z.enum(["OK", "ALARM", "INSUFFICIENT_DATA"]),
  reason: z.string().trim().min(1, "Enter a reason").max(1023, "At most 1,023 characters"),
});
export type TAlarmStateBody = z.output<typeof alarmStateSchema>;

export const alarmSchema = z
  .object({
    name: alarmName,
    description: z.string().trim().max(1024, "At most 1,024 characters").default(""),
    namespace,
    metricName,
    dimensions,
    stat: z.enum(STATS),
    period,
    comparison: z.enum(COMPARISONS),
    threshold: z.number({ error: "Enter a number" }).finite("Enter a number"),
    evaluationPeriods: z.number().int().min(1, "At least 1").max(100, "At most 100"),
    datapointsToAlarm: z.number().int().min(1, "At least 1").max(100, "At most 100"),
    treatMissing: z.enum(MISSING).default("missing"),
    alarmActions: z.array(snsArn).max(5, "At most 5 actions").default([]),
    okActions: z.array(snsArn).max(5, "At most 5 actions").default([]),
  })
  .refine((a) => a.datapointsToAlarm <= a.evaluationPeriods, { message: "At most the number of periods", path: ["datapointsToAlarm"] });
export type TAlarmBody = z.output<typeof alarmSchema>;

export const logGroupQuerySchema = z.object({ name: logGroup });
export const logEventsQuerySchema = z.object({ group: logGroup, stream: z.string().min(1, "Enter a stream").max(512, "At most 512 characters") });

export const searchSchema = z.object({ group: logGroup, pattern: z.string().max(1024, "At most 1,024 characters").default(""), minutes });
export type TSearchBody = z.output<typeof searchSchema>;

export const insightsSchema = z.object({
  groups: z.array(logGroup).min(1, "Choose a log group").max(10, "At most 10 log groups"),
  query: z.string().trim().min(1, "Enter a query").max(10000, "At most 10,000 characters"),
  minutes,
});
export type TInsightsBody = z.output<typeof insightsSchema>;

export const metricFilterSchema = z.object({
  group: logGroup,
  name: z
    .string()
    .trim()
    .min(1, "Enter a filter name")
    .max(512, "At most 512 characters")
    .regex(/^[^:*]+$/, "No colons or asterisks"),
  pattern: z.string().max(1024, "At most 1,024 characters"),
  namespace,
  metricName,
  /** "1" to count lines, or a field such as $.latency. */
  value: z.string().trim().min(1, "Enter a value, such as 1").max(100, "At most 100 characters"),
  defaultValue: z.number().finite().optional(),
});
export type TMetricFilterBody = z.output<typeof metricFilterSchema>;

export const metricFilterDeleteSchema = z.object({ group: logGroup, name: z.string().min(1, "Enter a filter name").max(512, "At most 512 characters") });

export const retentionSchema = z.object({
  group: logGroup,
  /** null: keep forever. */
  days: oneOf(RETENTION_DAYS, "Not a retention CloudWatch Logs offers").nullable(),
});
export type TRetentionBody = z.output<typeof retentionSchema>;

const wholeNumber = (message: string) => z.string().trim().regex(/^\d+$/, message);
const decimal = z.string().trim().regex(/^-?\d+(\.\d+)?$/, "Enter a number");

/** Name=Value lines into dimensions; a line without "=" is kept whole so the API names it. */
const dimensionLines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf("=");
      return i > 0 ? { name: line.slice(0, i).trim(), value: line.slice(i + 1).trim() } : { name: line, value: "" };
    });

/** The alarm dialog's fields, as typed. */
export const alarmFormSchema = z
  .object({
    /** Required fields are checked here too, so every error shows at once. */
    name: z.string().trim().min(1, "Enter an alarm name"),
    description: z.string(),
    namespace: z.string().trim().min(1, "Enter a namespace"),
    metricName: z.string().trim().min(1, "Enter a metric name"),
    dimensions: z.string(),
    stat: z.enum(STATS),
    period: z.string(),
    comparison: z.enum(COMPARISONS),
    threshold: decimal,
    evaluationPeriods: wholeNumber("1 to 100"),
    datapointsToAlarm: wholeNumber("1 to 100"),
    treatMissing: z.enum(MISSING),
    alarmTopic: z.string(),
    okTopic: z.string(),
    /** Actions the dialog doesn't show, kept as they are. */
    otherAlarmActions: z.array(z.string()),
    otherOkActions: z.array(z.string()),
  })
  .transform(
    (f): z.input<typeof alarmSchema> => ({
      name: f.name,
      description: f.description,
      namespace: f.namespace,
      metricName: f.metricName,
      dimensions: dimensionLines(f.dimensions),
      stat: f.stat,
      period: Number(f.period),
      comparison: f.comparison,
      threshold: Number(f.threshold),
      evaluationPeriods: Number(f.evaluationPeriods),
      datapointsToAlarm: Number(f.datapointsToAlarm),
      treatMissing: f.treatMissing,
      alarmActions: [...(f.alarmTopic ? [f.alarmTopic] : []), ...f.otherAlarmActions],
      okActions: [...(f.okTopic ? [f.okTopic] : []), ...f.otherOkActions],
    }),
  )
  .pipe(alarmSchema);
export type TAlarmForm = z.input<typeof alarmFormSchema>;

export const metricFilterFormSchema = z
  .object({
    group: z.string(),
    name: z.string().trim().min(1, "Enter a filter name"),
    pattern: z.string(),
    namespace: z.string().trim().min(1, "Enter a namespace"),
    metricName: z.string().trim().min(1, "Enter a metric name"),
    value: z.string().trim().min(1, "Enter a value, such as 1"),
    defaultValue: z.union([z.literal(""), decimal]),
  })
  .transform(
    (f): z.input<typeof metricFilterSchema> => ({ group: f.group, name: f.name, pattern: f.pattern, namespace: f.namespace, metricName: f.metricName, value: f.value, defaultValue: f.defaultValue === "" ? undefined : Number(f.defaultValue) }),
  )
  .pipe(metricFilterSchema);
export type TMetricFilterForm = z.input<typeof metricFilterFormSchema>;

export const putMetricFormSchema = z.object({ value: decimal });
