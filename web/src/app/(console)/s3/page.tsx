import type { Metadata } from "next";

import { BucketsScreen } from "@/features/s3/components/BucketsScreen";

export const metadata: Metadata = { title: "S3 buckets" };

export default function S3Page() {
  return <BucketsScreen />;
}
