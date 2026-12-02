/** A statement ID may hold only letters, digits, hyphens and underscores. */
const statementId = (rule: string) => `${rule.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 90)}-events`;

/** The command that lets one rule call one function, and nothing else. In Terraform: aws_lambda_permission. */
export const addPermissionCommand = (functionName: string, ruleName: string, ruleArn: string) =>
  [
    "aws lambda add-permission \\",
    `  --function-name ${functionName} \\`,
    `  --statement-id ${statementId(ruleName)} \\`,
    "  --action lambda:InvokeFunction \\",
    "  --principal events.amazonaws.com \\",
    `  --source-arn ${ruleArn}`,
  ].join("\n");
