export type TCheckResult = "pass" | "fail" | "info";
export type TCheck = { step: string; result: TCheckResult; text: string };

/** What a call acted on, worked out from the event's resources or its request parameters. */
export type TEventResource = { type: string; name: string; href: string | null };

export type TEventSummary = {
  id: string;
  time: string | null;
  name: string;
  /** "sqs.amazonaws.com" */
  source: string;
  /** "SQS" */
  service: string;
  /** A user name, "role/session", "root", or the service that made the call. */
  user: string;
  userType: string;
  readOnly: boolean;
  /** "Management" or "Data". */
  category: string;
  error: string | null;
  errorMessage: string | null;
  resource: TEventResource | null;
  /** Credited to the emulator's own user: other IAM users are credited to it too. */
  byEmulator: boolean;
  /** Made by the emulator itself, such as AWS Config's recorder polling. */
  internal: boolean;
};

export type TEventPage = {
  events: TEventSummary[];
  /** Pass back as `next` for older events; null when there are none. */
  next: string | null;
  /** How many events were read to find these. */
  scanned: number;
};

export type TEvent = TEventSummary & {
  region: string;
  accessKeyId: string | null;
  principal: string | null;
  userAgent: string | null;
  sourceIp: string | null;
  userHref: string | null;
  requestParameters: string | null;
  responseElements: string | null;
  raw: string;
  verdict: string;
  checks: TCheck[];
};

export type TTrailSummary = {
  name: string;
  arn: string;
  bucket: string;
  prefix: string | null;
  homeRegion: string;
  multiRegion: boolean;
  logging: boolean;
  latestDelivery: string | null;
  latestDeliveryError: string | null;
};

export type TReadWrite = "All" | "ReadOnly" | "WriteOnly";

export type TSelector = { readWrite: TReadWrite; management: boolean; dataBuckets: string[]; otherData: string[] };

export type TFileRecord = { time: string | null; name: string; service: string; user: string; category: string; error: string | null };

export type TTrailFile = { key: string; size: number; modified: string | null; records: TFileRecord[] };

export type TTrail = TTrailSummary & {
  validation: boolean;
  globalEvents: boolean;
  latestDeliveryAttempt: string | null;
  startTime: string | null;
  stopTime: string | null;
  selectors: TSelector[];
  /** Advanced event selectors, shown as JSON: the console edits only basic ones. */
  advancedSelectors: string | null;
  verdict: string;
  checks: TCheck[];
  bucketExists: boolean;
  policy: string | null;
  /** The statements CloudTrail needs in the bucket's policy, as JSON. */
  neededPolicy: string;
  policyOk: boolean;
  objectCount: number;
  files: TTrailFile[];
  tags: { key: string; value: string }[];
};

export type TPolicyResult = { bucket: string; policy: string; added: number };
