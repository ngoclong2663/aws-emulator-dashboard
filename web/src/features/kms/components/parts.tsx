"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { keyHref, keyName, stateStatus, stateText } from "../lib/kms";

export const ROOT = { label: "AWS KMS", href: "/kms" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const KmsNotice = () => (
  <ConsoleAlert>
    AWS Emulator really encrypts with these keys: a disabled key makes SQS, DynamoDB, Secrets Manager, S3, Kinesis and SNS refuse, as on AWS. Keys, and everything encrypted with them, are lost when the emulator stops.
  </ConsoleAlert>
);

export const KeyLink = ({ k }: { k: { id: string; aliases: string[] } }) => (
  <Link href={keyHref(k.id)} className={`${linkClass} break-all`}>
    {keyName(k)}
  </Link>
);

export const StateText = ({ state }: { state: string }) => <StatusIndicator type={stateStatus(state)}>{stateText(state)}</StatusIndicator>;
