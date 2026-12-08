export type { TCheck } from "@/features/cloudtrail/types";
import type { TCheck } from "@/features/cloudtrail/types";

export type TColumn = { name: string; type: string; comment: string | null };

/** "CSV", "JSON", "Parquet", "ORC", "Avro", "View" or "Other". */
export type TTableFormat = "CSV" | "JSON" | "Parquet" | "ORC" | "Avro" | "View" | "Other";

export type TTableSummary = {
  database: string;
  name: string;
  /** "EXTERNAL_TABLE", "VIRTUAL_VIEW", … */
  type: string;
  format: TTableFormat;
  location: string | null;
  columns: TColumn[];
  partitionKeys: TColumn[];
  created: string | null;
};

export type TDatabase = { name: string; description: string | null; location: string | null; created: string | null; tables: TTableSummary[] };

export type TCatalog = { databases: TDatabase[] };

export type TTableFile = { key: string; size: number; modified: string | null };

export type TPartition = { values: string[]; location: string | null; created: string | null };

export type TTable = TTableSummary & {
  serde: string | null;
  inputFormat: string | null;
  parameters: { key: string; value: string }[];
  partitions: TPartition[];
  /** Folders such as dt=2026-12-04 under the location that aren't loaded as partitions. */
  unloaded: string[];
  /** The newest 100 files under the location. */
  files: TTableFile[];
  fileCount: number;
  totalBytes: number;
  compressed: boolean;
  /** Objects in the location's bucket, of the emulator's 1,000. */
  bucketObjects: number | null;
  /** The statement that would create this table again. */
  ddl: string;
  verdict: string;
  checks: TCheck[];
};
