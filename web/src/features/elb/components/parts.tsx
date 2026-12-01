"use client";

import type { ComponentProps } from "react";
import Link from "next/link";

import { DetailPage as ResourceDetailPage, ListPage as ResourceListPage, PairsPanel } from "@/components/console/ResourcePages";

import { loadBalancerHref, nameOfArn, targetGroupHref } from "../lib/arn";
import { ElbNotice } from "./ElbNotice";

export { PairsPanel };

export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const BalancerLink = ({ arn, onClick }: { arn: string; onClick?: () => void }) => (
  <Link href={loadBalancerHref(arn)} className={linkClass} onClick={onClick}>
    {nameOfArn(arn)}
  </Link>
);

export const GroupLink = ({ arn }: { arn: string }) => (
  <Link href={targetGroupHref(arn)} className={linkClass}>
    {nameOfArn(arn)}
  </Link>
);

const ROOT = { label: "EC2", href: "/ec2/instances" };

type TDetailProps = Omit<ComponentProps<typeof ResourceDetailPage>, "root" | "notice" | "name"> & { arn: string };
export const DetailPage = ({ arn, ...props }: TDetailProps) => <ResourceDetailPage {...props} root={ROOT} name={nameOfArn(arn) || props.noun} notice={<ElbNotice />} />;

type TListProps = Omit<ComponentProps<typeof ResourceListPage>, "root" | "notice">;
export const ListPage = (props: TListProps) => <ResourceListPage {...props} root={ROOT} notice={<ElbNotice />} />;
