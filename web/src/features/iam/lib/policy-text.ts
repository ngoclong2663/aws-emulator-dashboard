/** IAM returns policy documents URL-encoded. Decode and pretty-print for display. */
export function prettyPolicy(raw: string): string {
  let text = raw;
  try {
    text = decodeURIComponent(raw);
  } catch {
    // Already decoded.
  }
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** Principals named in a trust policy: services, AWS principals and federated providers. */
export function trustedEntities(rawTrustPolicy: string): string[] {
  try {
    const doc = JSON.parse(prettyPolicy(rawTrustPolicy)) as { Statement?: { Principal?: unknown }[] | { Principal?: unknown } };
    const statements = Array.isArray(doc.Statement) ? doc.Statement : doc.Statement ? [doc.Statement] : [];
    const out: string[] = [];
    for (const st of statements) {
      const principal = st.Principal;
      if (principal === "*") out.push("Anyone (*)");
      else if (principal && typeof principal === "object") {
        for (const value of Object.values(principal as Record<string, string | string[]>)) {
          out.push(...(Array.isArray(value) ? value : [value]));
        }
      }
    }
    return [...new Set(out)];
  } catch {
    return [];
  }
}

export const TRUST_TEMPLATE = JSON.stringify(
  {
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
  },
  null,
  2,
);

export const POLICY_TEMPLATE = JSON.stringify(
  {
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Action: ["s3:GetObject", "s3:ListBucket"], Resource: ["arn:aws:s3:::my-bucket", "arn:aws:s3:::my-bucket/*"] }],
  },
  null,
  2,
);
