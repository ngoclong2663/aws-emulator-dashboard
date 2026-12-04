This console runs on **AWS Emulator**, AWS's own tool that answers AWS API calls on your machine. That's what makes this course hands-on for free: you create real queues, buckets, tables and functions with the same APIs, the AWS CLI and Terraform you'd use on AWS, and nothing is billed.

## How a unit works

1. **Lessons** explain a topic at the depth the exam asks for, with the traps it likes.
2. **Try it** boxes send you to a console page to see the idea work. They look like this:

```tryit
{
  "title": "Find your way around",
  "href": "/",
  "steps": [
    "Open the console's home page: it lists every service the emulator runs here, and what each one holds.",
    "Open **Architecture designer**: later units use it to design and price architectures."
  ]
}
```

3. A **quiz** in the exam's format closes the unit. Answer, press **Submit**, and open **View explanation** to read why each option is right or wrong. When you finish, **Review** shows your score by domain and every mistake.

Your progress (lessons done, quiz attempts) stays in this browser. Nothing is sent anywhere.

## What the emulator does, and doesn't

| Real behaviour you can see | Only a setting here |
|---|---|
| Queues, topics, event buses and functions really deliver: a message arrives, a dead-letter queue fills, a rule matches | Instances never boot: an EC2 instance has a state but runs nothing |
| Permissions are checked: a missing queue policy really stops a delivery | Multi-AZ, failover and scaling are stored, but nothing fails over |
| S3, DynamoDB, Parameter Store and Secrets Manager hold real data | Real network traffic between resources |

So the course uses the emulator for what can be shown, and says **"on AWS"** when a lesson describes behaviour you can't see here, such as a database failing over. The exam is about design decisions, and those you can practise either way.

Two more things to know:
- **Data is kept in memory.** Restarting the emulator (`make emulator-restart`) empties it, which is handy between exercises.
- **Prices are AWS's.** The cost figures in the designer and on Resources by tag come from AWS's public price list, saved with the console. No AWS account is needed.

## Using the AWS CLI with the emulator

Some Try it steps use the AWS CLI, as you would on AWS. Point a shell at the emulator first. These lines assume the emulator is on port 9297, the console's default:

```bash
export AWS_ENDPOINT_URL=https://127.0.0.1:9297
export AWS_SHARED_CREDENTIALS_FILE=~/.aws/emulator/9297/emulator_credentials
export AWS_CONFIG_FILE=~/.aws/emulator/9297/config
export AWS_CA_BUNDLE=~/.aws/emulator/9297/ca.pem
export AWS_EC2_METADATA_DISABLED=true
export AWS_DISABLE_HOST_PREFIX_INJECTION=true
export AWS_REGION=us-east-1
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE

aws sts get-caller-identity   # Account 000000000000 means you're on the emulator
```

**Check the account every time.** If it isn't `000000000000`, the shell is talking to real AWS, and what you create is billed.
