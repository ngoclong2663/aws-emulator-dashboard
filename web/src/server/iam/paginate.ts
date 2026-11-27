import "server-only";

/** Collects every page of an IAM list call (Marker / IsTruncated). */
export async function collect<TPage extends { IsTruncated?: boolean; Marker?: string }, TItem>(
  fetchPage: (marker: string | undefined) => Promise<TPage>,
  pick: (page: TPage) => TItem[] | undefined,
): Promise<TItem[]> {
  const out: TItem[] = [];
  let marker: string | undefined;
  do {
    const page = await fetchPage(marker);
    out.push(...(pick(page) ?? []));
    marker = page.IsTruncated ? page.Marker : undefined;
  } while (marker);
  return out;
}
