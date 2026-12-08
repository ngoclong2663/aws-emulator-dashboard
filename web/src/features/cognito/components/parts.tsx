"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";

import { identityPoolHref, IDENTITY_POOLS_HREF, poolHref, POOLS_HREF } from "../lib/cognito";

export { CheckList, JsonField, mono, none, RoleLink, stamp, Toggle } from "@/features/stepfunctions/components/parts";

export const ROOT = { label: "Cognito", href: POOLS_HREF };
export const IDENTITY_SECTION = { label: "Identity pools", href: IDENTITY_POOLS_HREF };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const CognitoNotice = () => (
  <ConsoleAlert>
    <span className="block max-w-[75ch]">
      AWS Emulator runs sign-up, sign-in and identity pools, and its tokens verify against each pool&apos;s keys. It delivers no confirmation codes and serves no hosted sign-in page: confirm users here, and sign in with the API or from these pages.
    </span>
  </ConsoleAlert>
);

export const PoolLink = ({ id, name }: { id: string; name: string }) => (
  <Link href={poolHref(id)} className={`${linkClass} break-all`}>
    {name}
  </Link>
);

export const IdentityPoolLink = ({ id, name }: { id: string; name: string }) => (
  <Link href={identityPoolHref(id)} className={`${linkClass} break-all`}>
    {name}
  </Link>
);
