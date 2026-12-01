import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";

const TASKS = [
  { title: "Launch an instance", href: "/ec2/launch", text: "Configuration only: no machine boots." },
  { title: "Create a database", href: "/rds/databases/create", text: "PostgreSQL, MySQL or MariaDB." },
  { title: "Create a load balancer", href: "/ec2/load-balancers/create", text: "With listeners and target groups." },
];

export function GetStartedWidget() {
  return (
    <ConsoleContainer title="Get started">
      <ul className="flex flex-col">
        {TASKS.map((task) => (
          <li key={task.href} className="border-b border-rule py-2.5 first:pt-0">
            <Link href={task.href} className="font-semibold text-link hover:text-link-hover hover:underline">
              {task.title}
            </Link>
            <p className="text-pretty text-muted-foreground">{task.text}</p>
          </li>
        ))}
        <li className="pt-2.5">
          <p className="font-semibold">Apply the Terraform example</p>
          <p className="text-pretty text-muted-foreground">
            Run <code className="font-mono text-[13px] text-foreground">make tf-apply</code> in the project folder.
          </p>
        </li>
      </ul>
    </ConsoleContainer>
  );
}
