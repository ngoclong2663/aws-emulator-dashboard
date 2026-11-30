/** ".../<name>/<id>", for load balancers and target groups. */
export const nameOfArn = (arn: string) => arn.split("/").at(-2) ?? arn;

export const loadBalancerHref = (arn: string) => `/ec2/load-balancers/view?arn=${encodeURIComponent(arn)}`;
export const targetGroupHref = (arn: string) => `/ec2/target-groups/view?arn=${encodeURIComponent(arn)}`;
