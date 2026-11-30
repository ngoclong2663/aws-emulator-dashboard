import "server-only";

import type { ResourceType, Tag } from "@aws-sdk/client-ec2";

export const nameOf = (tags: Tag[] | undefined) => tags?.find((t) => t.Key === "Name")?.Value || null;

export const nameTag = (type: ResourceType, name: string) =>
  name ? [{ ResourceType: type, Tags: [{ Key: "Name", Value: name }] }] : undefined;

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every item of a paginated EC2 call. */
export async function collect<TPage, TItem>(pages: AsyncIterable<TPage>, items: (page: TPage) => TItem[] | undefined): Promise<TItem[]> {
  const all: TItem[] = [];
  for await (const page of pages) all.push(...(items(page) ?? []));
  return all;
}

/** Waits for a NAT gateway: about 2 s in the emulator, up to 60 s here. */
export async function waitFor(check: () => Promise<boolean>): Promise<boolean> {
  for (let i = 0; i < 60; i += 1) {
    if (await check()) return true;
    await sleep(1000);
  }
  return false;
}
