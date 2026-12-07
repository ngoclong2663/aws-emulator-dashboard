import type { TSubscription } from "@/features/sns/types";

export type TDimension = { name: string; value: string };

export type TNamespace = { name: string; metrics: number };

export type TMetric = { namespace: string; name: string; dimensions: TDimension[] };

/** `t` is ISO 8601; points come oldest first. */
export type TPoint = { t: string; v: number };

export type TAlarmState = "OK" | "ALARM" | "INSUFFICIENT_DATA";

export type TAlarm = {
  name: string;
  arn: string;
  kind: "metric" | "composite";
  state: TAlarmState;
  reason: string;
  updatedAt: string | null;
  /** A metric alarm's metric; null for a composite alarm or one on metric math. */
  metric: (TMetric & { stat: string; period: number }) | null;
  /** "GreaterThanThreshold"…; null for a composite alarm. */
  comparison: string | null;
  threshold: number | null;
  evaluationPeriods: number | null;
  datapointsToAlarm: number | null;
  /** missing, notBreaching, breaching or ignore. */
  treatMissing: string | null;
  /** A composite alarm's rule. */
  rule: string | null;
  actionsEnabled: boolean;
  alarmActions: string[];
  okActions: string[];
  insufficientActions: string[];
};

export type THistoryItem = { at: string | null; type: string; summary: string };

/** One action, followed to where it goes. */
export type TAlarmAction = {
  arn: string;
  on: TAlarmState;
  kind: "sns" | "autoscaling" | "ec2" | "lambda" | "other";
  name: string;
  /** For an SNS action: whether the topic exists and who gets its messages. */
  topic: { exists: boolean; subscriptions: TSubscription[] } | null;
};

/** A datapoint in the alarm's evaluation window, and whether it crosses the threshold. */
export type TWindowPoint = TPoint & { breaching: boolean };

export type TAlarmDetails = TAlarm & {
  description: string;
  /** The last periods of the alarm's metric; null for a composite alarm. */
  window: TWindowPoint[] | null;
  /** A composite alarm's children, from its rule. */
  children: { name: string; state: TAlarmState | null }[];
  actions: TAlarmAction[];
  history: THistoryItem[];
  /** How the alarm decides, and whether its notifications arrive. */
  explain: string[];
};

export type TDashboard = { name: string; size: number; modifiedAt: string | null };

export type TLogGroup = {
  name: string;
  arn: string;
  /** null: kept forever. */
  retentionDays: number | null;
  storedBytes: number;
  createdAt: string | null;
  kmsKeyId: string | null;
  metricFilters: number;
};

export type TMetricFilter = { name: string; pattern: string; namespace: string; metricName: string; value: string; defaultValue: number | null };

export type TSubscriptionFilter = { name: string; pattern: string; destination: string };

export type TLogStream = { name: string; firstEventAt: string | null; lastEventAt: string | null };

export type TLogGroupDetails = TLogGroup & {
  metricFilterList: TMetricFilter[];
  subscriptionFilters: TSubscriptionFilter[];
  /** The 50 streams with the latest events. */
  streams: TLogStream[];
};

export type TLogEvent = { t: string; message: string; stream: string | null };

export type TInsightsResult = { queryId: string; status: string; fields: string[]; rows: string[][]; matched: number | null; scanned: number | null };
