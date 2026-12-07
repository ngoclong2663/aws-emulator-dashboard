export const streamHref = (name: string) => `/kinesis/stream?name=${encodeURIComponent(name)}`;

export const POSITIONS = [
  { value: "TRIM_HORIZON", label: "Oldest record (TRIM_HORIZON)" },
  { value: "LATEST", label: "After the newest record (LATEST)" },
  { value: "AT_SEQUENCE_NUMBER", label: "At a sequence number" },
  { value: "AFTER_SEQUENCE_NUMBER", label: "After a sequence number" },
  { value: "AT_TIMESTAMP", label: "From a time (AT_TIMESTAMP)" },
] as const;

/** "ACTIVE" → "Active". */
export const statusText = (status: string) => (status ? status[0] + status.slice(1).toLowerCase() : "-");

/** 24 → "24 hours (1 day)". */
export const retentionText = (hours: number) => `${hours.toLocaleString("en-US")} hours${hours % 24 === 0 ? ` (${hours / 24} ${hours === 24 ? "day" : "days"})` : ""}`;
