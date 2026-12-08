export const CATALOG_HREF = "/glue";
export const tableHref = (database: string, name: string) => `/glue/table?database=${encodeURIComponent(database)}&name=${encodeURIComponent(name)}`;
/** The editor with a query filled in. */
export const queryTableHref = (database: string, name: string) =>
  `/athena?database=${encodeURIComponent(database)}&sql=${encodeURIComponent(`SELECT * FROM "${database}"."${name}" LIMIT 10`)}`;
/** The S3 page of the bucket an "s3://bucket/a/b/" location is in. */
export function s3Href(uri: string | null): string | null {
  const m = uri?.match(/^s3a?:\/\/([^/]+)/);
  return m ? `/s3/${encodeURIComponent(m[1])}` : null;
}

/** "s3://bucket/a/b/" as its bucket and key prefix ("a/b/"). */
export function splitS3(uri: string): { bucket: string; prefix: string } | null {
  const m = uri.match(/^s3a?:\/\/([^/]+)\/?(.*)$/);
  if (!m) return null;
  return { bucket: m[1], prefix: m[2] && !m[2].endsWith("/") ? `${m[2]}/` : m[2] };
}
