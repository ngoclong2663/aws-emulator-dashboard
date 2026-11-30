/**
 * Operations the emulator allows whatever the policies say: measured on 1.0.635 with a user that
 * has no policies. The list holds what was tested, so an operation missing here may behave either way.
 */
export const NOT_ENFORCED = [
  "sqs:ListQueues",
  "ssm:PutParameter",
  "ssm:DeleteParameter",
  "ssm:DescribeParameters",
  "elasticloadbalancing:DescribeLoadBalancers",
  "lambda:ListFunctions",
  "ecs:ListClusters",
  "events:ListRules",
];

export const isNotEnforced = (action: string) => NOT_ENFORCED.some((a) => a.toLowerCase() === action.toLowerCase());
