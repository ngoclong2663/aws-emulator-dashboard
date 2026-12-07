"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { statusText, streamHref } from "../lib/kinesis";

export const ROOT = { label: "Kinesis Data Streams", href: "/kinesis" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const KinesisNotice = () => (
  <ConsoleAlert>
    AWS Emulator keeps records and reads them back from any position. A Lambda trigger on a stream delivers nothing. Streams and their records are lost when the emulator stops.
  </ConsoleAlert>
);

export const StreamLink = ({ name }: { name: string }) => (
  <Link href={streamHref(name)} className={linkClass}>
    {name}
  </Link>
);

export const StatusText = ({ status }: { status: string }) => <StatusIndicator type={status === "ACTIVE" ? "success" : status === "DELETING" ? "stopped" : "pending"}>{statusText(status)}</StatusIndicator>;
