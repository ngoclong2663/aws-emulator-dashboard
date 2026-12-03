# A small three-tier-style stack, applied to AWS Emulator (to see in the Emulator Console) or to your
# AWS account. Run it from the repository root (Terraform runs in Docker):
#   make tf-apply                               # the emulator
#   make tf-apply TARGET=aws AWS_PROFILE=<you>  # your AWS account, with your credentials: it costs money
# Every resource is tagged Project and Environment: the console's "Resources by tag" finds them.
#
# Provider v5 on purpose: v6 reads S3 bucket tags through the S3 Control API, whose host name
# starts with the account ID (000000000000.s3-control...), which can't reach the emulator.

terraform {
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 5.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.0" }
  }
}

variable "target" {
  description = "emulator: AWS Emulator on this machine. aws: your AWS account, with your own credentials (AWS_PROFILE, AWS_* keys or SSO)."
  type        = string
  default     = "emulator"
  validation {
    condition     = contains(["emulator", "aws"], var.target)
    error_message = "target must be emulator or aws."
  }
}
variable "project" {
  description = "The Project tag on every resource."
  type        = string
  default     = "tf-demo"
}
variable "region" {
  type    = string
  default = "us-east-1"
}
# The Makefile passes EMULATOR_PORT, so the stack can go to another emulator.
variable "emulator_port" { default = 9297 }
locals {
  on_emulator = var.target == "emulator"
  emulator    = "https://127.0.0.1:${var.emulator_port}"
}

# On the emulator: its endpoints and credentials file; the CA comes from AWS_CA_BUNDLE (set by the
# make targets). On AWS: no endpoints, and the default credential chain.
provider "aws" {
  region                   = var.region
  shared_credentials_files = local.on_emulator ? [pathexpand("~/.aws/emulator/${var.emulator_port}/emulator_credentials")] : null
  skip_metadata_api_check  = local.on_emulator
  skip_region_validation   = local.on_emulator
  s3_use_path_style        = local.on_emulator
  default_tags {
    tags = { Project = var.project, Environment = var.target }
  }
  dynamic "endpoints" {
    for_each = local.on_emulator ? [local.emulator] : []
    content {
      ec2         = endpoints.value
      s3          = endpoints.value
      iam         = endpoints.value
      sts         = endpoints.value
      sqs         = endpoints.value
      ssm         = endpoints.value
      dynamodb    = endpoints.value
      elbv2       = endpoints.value
      rds         = endpoints.value
      elasticache = endpoints.value
      events      = endpoints.value
      scheduler   = endpoints.value
      lambda      = endpoints.value
    }
  }
}
data "aws_caller_identity" "me" {}

data "aws_ssm_parameter" "al2023" { name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64" }
data "aws_availability_zones" "azs" {}

resource "aws_vpc" "main" {
  cidr_block = "10.30.0.0/16"
  tags       = { Name = "tf-demo" }
}
resource "aws_subnet" "public" {
  count                   = 2
  vpc_id                  = aws_vpc.main.id
  cidr_block              = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)
  availability_zone       = data.aws_availability_zones.azs.names[count.index]
  map_public_ip_on_launch = true
  tags                    = { Name = "tf-public-${count.index}" }
}
resource "aws_subnet" "private" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index + 10)
  availability_zone = data.aws_availability_zones.azs.names[count.index]
  tags              = { Name = "tf-private-${count.index}" }
}
resource "aws_internet_gateway" "igw" { vpc_id = aws_vpc.main.id }
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.igw.id
  }
}
resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}
# AWS blocks what these groups don't allow. The emulator doesn't, for a load balancer.
# Everyone reaches the load balancer, and only the load balancer reaches the instance.
resource "aws_security_group" "lb" {
  name   = "tf-lb"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_security_group" "web" {
  name   = "tf-web"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port       = 80
    to_port         = 80
    protocol        = "tcp"
    security_groups = [aws_security_group.lb.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_instance" "web" {
  ami                    = data.aws_ssm_parameter.al2023.value
  instance_type          = "t3.micro"
  subnet_id              = aws_subnet.public[0].id
  vpc_security_group_ids = [aws_security_group.web.id]
  tags                   = { Name = "tf-web" }
}
# The load balancer takes about a minute: the provider waits before it checks.
resource "aws_lb" "web" {
  name               = "tf-demo-web"
  load_balancer_type = "application"
  security_groups    = [aws_security_group.lb.id]
  subnets            = aws_subnet.public[*].id
  depends_on         = [aws_internet_gateway.igw]
}
resource "aws_lb_target_group" "web" {
  name     = "tf-demo-web"
  port     = 80
  protocol = "HTTP"
  vpc_id   = aws_vpc.main.id
  health_check { path = "/healthz" }
}
resource "aws_lb_target_group_attachment" "web" {
  target_group_arn = aws_lb_target_group.web.arn
  target_id        = aws_instance.web.id
}
resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.web.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web.arn
  }
}
resource "aws_lb_listener_rule" "status" {
  listener_arn = aws_lb_listener.http.arn
  priority     = 10
  condition {
    path_pattern { values = ["/status"] }
  }
  action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      message_body = "ok"
      status_code  = "200"
    }
  }
}

# The database takes about 80 seconds: the provider waits before it checks.
# Its password is managed by RDS in Secrets Manager, so none is written here or in the state.
resource "aws_db_subnet_group" "data" {
  name       = "tf-demo"
  subnet_ids = aws_subnet.private[*].id
}
resource "aws_security_group" "db" {
  name   = "tf-db"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.web.id]
  }
}
resource "aws_db_instance" "main" {
  identifier                  = "tf-demo"
  engine                      = "postgres"
  engine_version              = "17"
  instance_class              = "db.t3.micro"
  allocated_storage           = 20
  db_name                     = "app"
  username                    = "app"
  manage_master_user_password = true
  db_subnet_group_name        = aws_db_subnet_group.data.name
  vpc_security_group_ids      = [aws_security_group.db.id]
  skip_final_snapshot         = true
}

# The cache takes about 30 seconds: the provider waits before it checks.
resource "aws_elasticache_subnet_group" "cache" {
  name       = "tf-demo"
  subnet_ids = aws_subnet.private[*].id
}
# The emulator enforces this group: without port 6379, connections are refused.
resource "aws_security_group" "cache" {
  name   = "tf-cache"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [aws_security_group.web.id]
  }
}
resource "aws_elasticache_replication_group" "main" {
  replication_group_id       = "tf-demo"
  description                = "Sessions"
  engine                     = "valkey"
  engine_version             = "8.0"
  node_type                  = "cache.t3.micro"
  num_cache_clusters         = 2
  automatic_failover_enabled = true
  subnet_group_name          = aws_elasticache_subnet_group.cache.name
  security_group_ids         = [aws_security_group.cache.id]
  # The emulator reports another port than the one asked for. Without this, every apply would
  # replace the cache and lose its data.
  lifecycle { ignore_changes = [port] }
}

# Bucket names are global on AWS: there it gets the account ID.
resource "aws_s3_bucket" "assets" {
  bucket = local.on_emulator ? "tf-demo-assets" : "tf-demo-assets-${data.aws_caller_identity.me.account_id}"
}
resource "aws_sqs_queue" "jobs" { name = "tf-demo-jobs" }

# Orders of 10 or more go to the queue. Without the queue policy nothing would arrive, and no error
# would say so.
resource "aws_cloudwatch_event_bus" "shop" { name = "tf-demo-shop" }
resource "aws_cloudwatch_event_rule" "orders" {
  name           = "tf-demo-big-orders"
  event_bus_name = aws_cloudwatch_event_bus.shop.name
  event_pattern = jsonencode({
    source        = ["shop"]
    "detail-type" = ["Order placed"]
    detail        = { total = [{ numeric = [">=", 10] }] }
  })
}
resource "aws_cloudwatch_event_target" "orders" {
  rule           = aws_cloudwatch_event_rule.orders.name
  event_bus_name = aws_cloudwatch_event_bus.shop.name
  target_id      = "jobs"
  arn            = aws_sqs_queue.jobs.arn
}
resource "aws_sqs_queue_policy" "jobs" {
  queue_url = aws_sqs_queue.jobs.url
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "events.amazonaws.com" }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.jobs.arn
      Condition = { ArnEquals = { "aws:SourceArn" = aws_cloudwatch_event_rule.orders.arn } }
    }]
  })
}

# Off, so that it doesn't fill the queue.
resource "aws_iam_role" "scheduler" {
  name = "tf-demo-scheduler"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "scheduler.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}
resource "aws_iam_role_policy" "scheduler" {
  role = aws_iam_role.scheduler.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sqs:SendMessage", Resource = aws_sqs_queue.jobs.arn }]
  })
}
resource "aws_scheduler_schedule" "report" {
  name                         = "tf-demo-report"
  schedule_expression          = "cron(0 9 ? * MON-FRI *)"
  schedule_expression_timezone = "Asia/Ho_Chi_Minh"
  state                        = "DISABLED"
  flexible_time_window { mode = "OFF" }
  target {
    arn      = aws_sqs_queue.jobs.arn
    role_arn = aws_iam_role.scheduler.arn
    input    = jsonencode({ job = "report" })
  }
}

resource "aws_dynamodb_table" "orders" {
  name         = "tf-demo-orders"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"
  attribute {
    name = "id"
    type = "S"
  }
}
resource "aws_ssm_parameter" "api_url" {
  name  = "/tf-demo/api-url"
  type  = "String"
  value = "https://api.local"
}
resource "aws_iam_role" "app" {
  name = "tf-demo-app"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

output "instance" { value = "${aws_instance.web.id} ${aws_instance.web.private_ip} ${aws_instance.web.public_ip}" }

# A Python function, called by its own queue and by a rule of the shop bus. The emulator runs it.
data "archive_file" "worker" {
  type        = "zip"
  output_path = "${path.module}/.build/worker.zip"
  source {
    filename = "worker.py"
    content  = <<-PY
      import json

      def handler(event, context):
          print(json.dumps(event))
          return {"ok": True}
    PY
  }
}
resource "aws_iam_role" "worker" {
  name = "tf-demo-worker"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}
# Without it the function writes no log.
resource "aws_iam_role_policy_attachment" "worker_logs" {
  role       = aws_iam_role.worker.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}
resource "aws_iam_role_policy" "worker_queue" {
  role = aws_iam_role.worker.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = aws_sqs_queue.work.arn }]
  })
}
resource "aws_sqs_queue" "work" { name = "tf-demo-work" }
resource "aws_lambda_function" "worker" {
  function_name    = "tf-demo-worker"
  role             = aws_iam_role.worker.arn
  runtime          = "python3.12"
  handler          = "worker.handler"
  filename         = data.archive_file.worker.output_path
  source_code_hash = data.archive_file.worker.output_base64sha256
  depends_on       = [aws_iam_role_policy_attachment.worker_logs]
}
resource "aws_lambda_event_source_mapping" "work" {
  event_source_arn = aws_sqs_queue.work.arn
  function_name    = aws_lambda_function.worker.arn
  batch_size       = 5
  depends_on       = [aws_iam_role_policy.worker_queue]
}
resource "aws_cloudwatch_event_rule" "all_orders" {
  name           = "tf-demo-all-orders"
  event_bus_name = aws_cloudwatch_event_bus.shop.name
  event_pattern  = jsonencode({ source = ["shop"], "detail-type" = ["Order placed"] })
}
resource "aws_cloudwatch_event_target" "worker" {
  rule           = aws_cloudwatch_event_rule.all_orders.name
  event_bus_name = aws_cloudwatch_event_bus.shop.name
  target_id      = "worker"
  arn            = aws_lambda_function.worker.arn
}
# Without it the rule doesn't call the function, and nothing says so.
resource "aws_lambda_permission" "all_orders" {
  statement_id  = "tf-demo-all-orders"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.worker.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.all_orders.arn
}

# --- The app's settings, as a backend reads them on AWS: where its database and cache are, and which
# secret holds the database password. `make local-deploy` runs the backend with the same names.
variable "local_deploy" {
  description = "true: the settings point at the PostgreSQL and Redis containers of make local-deploy, because the emulator's RDS and ElastiCache can't hold an app's data. false: at RDS and ElastiCache, as on AWS. Default: true on the emulator, false on AWS."
  type        = bool
  default     = null
}
locals {
  local_deploy = coalesce(var.local_deploy, local.on_emulator)
  db_host      = local.local_deploy ? "tf-demo-db" : aws_db_instance.main.address
  db_port      = local.local_deploy ? 5432 : aws_db_instance.main.port
  cache_url    = local.local_deploy ? "redis://tf-demo-cache:6379" : "redis://${aws_elasticache_replication_group.main.primary_endpoint_address}:6379"
}
resource "aws_ssm_parameter" "db_host" {
  name  = "/tf-demo/db/host"
  type  = "String"
  value = local.db_host
}
resource "aws_ssm_parameter" "db_port" {
  name  = "/tf-demo/db/port"
  type  = "String"
  value = tostring(local.db_port)
}
resource "aws_ssm_parameter" "db_name" {
  name  = "/tf-demo/db/name"
  type  = "String"
  value = aws_db_instance.main.db_name
}
# The RDS managed secret ({"username", "password"}), on AWS and locally: the PostgreSQL container takes its values.
resource "aws_ssm_parameter" "db_secret" {
  name  = "/tf-demo/db/secret-arn"
  type  = "String"
  value = aws_db_instance.main.master_user_secret[0].secret_arn
}
resource "aws_ssm_parameter" "cache_url" {
  name  = "/tf-demo/cache/url"
  type  = "String"
  value = local.cache_url
}
