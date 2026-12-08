import "server-only";

/**
 * The bucket policy statements CloudTrail and AWS Config need to deliver to a bucket,
 * and a check of a policy against them. Conditions are left aside: the emulator
 * doesn't require the `s3:x-amz-acl` one, and AWS's examples add it.
 */

type TStatement = {
  Sid?: string;
  Effect?: string;
  Principal?: unknown;
  Action?: string | string[];
  Resource?: string | string[];
  Condition?: unknown;
};

export type TNeed = { sid: string; action: string; resource: string; condition?: Record<string, Record<string, string>> };

export type TNeedResult = TNeed & { allowed: boolean; denied: boolean };

const FULL_CONTROL = { StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control" } };

/** Where the service writes: "<prefix>/AWSLogs/<account>/" (Config adds "Config/"). */
export function deliveryPath(service: "cloudtrail" | "config", prefix: string, account: string): string {
  return `${prefix ? `${prefix}/` : ""}AWSLogs/${account}/${service === "config" ? "Config/" : ""}`;
}

export function needsOf(service: "cloudtrail" | "config", bucket: string, prefix: string, account: string): TNeed[] {
  const bucketArn = `arn:aws:s3:::${bucket}`;
  const write = `${bucketArn}/${deliveryPath(service, prefix, account)}*`;
  if (service === "cloudtrail")
    return [
      { sid: "AWSCloudTrailAclCheck", action: "s3:GetBucketAcl", resource: bucketArn },
      { sid: "AWSCloudTrailWrite", action: "s3:PutObject", resource: write, condition: FULL_CONTROL },
    ];
  return [
    { sid: "AWSConfigBucketPermissionsCheck", action: "s3:GetBucketAcl", resource: bucketArn },
    { sid: "AWSConfigBucketExistenceCheck", action: "s3:ListBucket", resource: bucketArn },
    { sid: "AWSConfigBucketDelivery", action: "s3:PutObject", resource: write, condition: FULL_CONTROL },
  ];
}

export const statementOf = (service: "cloudtrail" | "config", n: TNeed) => ({
  Sid: n.sid,
  Effect: "Allow",
  Principal: { Service: `${service}.amazonaws.com` },
  Action: n.action,
  Resource: n.resource,
  ...(n.condition ? { Condition: n.condition } : {}),
});

export const neededPolicyText = (service: "cloudtrail" | "config", needs: TNeed[]) =>
  JSON.stringify({ Version: "2012-10-17", Statement: needs.map((n) => statementOf(service, n)) }, null, 2);

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : []);

/** IAM's wildcards: `*` any run of characters, `?` one. */
function glob(pattern: string, value: string, caseless = false): boolean {
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, caseless ? "i" : "");
  return re.test(value);
}

function principalMatches(principal: unknown, service: string): boolean {
  if (principal === "*") return true;
  if (!principal || typeof principal !== "object") return false;
  const p = principal as Record<string, unknown>;
  return list(p.Service).includes(`${service}.amazonaws.com`) || list(p.AWS).includes("*");
}

function statementsOf(policy: string | null): TStatement[] {
  if (!policy) return [];
  try {
    const doc = JSON.parse(policy) as { Statement?: TStatement | TStatement[] };
    return Array.isArray(doc.Statement) ? doc.Statement : doc.Statement ? [doc.Statement] : [];
  } catch {
    return [];
  }
}

const matches = (s: TStatement, service: string, n: TNeed) =>
  principalMatches(s.Principal, service) && list(s.Action).some((a) => glob(a, n.action, true)) && list(s.Resource).some((r) => glob(r, n.resource));

/** For each statement the service needs: does the policy allow it, or deny it? */
export function checkPolicy(policy: string | null, service: "cloudtrail" | "config", needs: TNeed[]): TNeedResult[] {
  const statements = statementsOf(policy);
  return needs.map((n) => ({
    ...n,
    allowed: statements.some((s) => s.Effect === "Allow" && matches(s, service, n)),
    denied: statements.some((s) => s.Effect === "Deny" && matches(s, service, n)),
  }));
}

/** The policy with the needed statements added: statements with the same Sid are replaced. Unchanged when it already allows them. */
export function mergePolicy(policy: string | null, service: "cloudtrail" | "config", needs: TNeed[]): { text: string; added: number } {
  const statements = statementsOf(policy);
  if (policy && checkPolicy(policy, service, needs).every((r) => r.allowed && !r.denied)) return { text: JSON.stringify({ Version: "2012-10-17", Statement: statements }, null, 2), added: 0 };
  const sids = new Set(needs.map((n) => n.sid));
  const kept = statements.filter((s) => !s.Sid || !sids.has(s.Sid));
  return { text: JSON.stringify({ Version: "2012-10-17", Statement: [...kept, ...needs.map((n) => statementOf(service, n))] }, null, 2), added: needs.length };
}
