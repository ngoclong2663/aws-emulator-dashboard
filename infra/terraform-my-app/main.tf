# The my-app network, so that it can be rebuilt after an emulator restart:
#   make tf-apply TF_DIR=terraform-my-app
# After a restart, delete terraform.tfstate here first: it describes what no longer exists.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}

variable "emulator" { default = "https://127.0.0.1:9297" }

provider "aws" {
  region                   = "us-east-1"
  shared_credentials_files = [pathexpand("~/.aws/emulator/9297/emulator_credentials")]
  skip_metadata_api_check  = true
  skip_region_validation   = true
  endpoints {
    ec2 = var.emulator
    iam = var.emulator
    sts = var.emulator
  }
}

resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
  tags       = { Name = "my-app" }

  # Remove this block to let Terraform delete or replace the VPC.
  lifecycle { prevent_destroy = true }
}

resource "aws_security_group" "ss" {
  name        = "ss"
  description = "aa"
  vpc_id      = aws_vpc.main.id

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  lifecycle { prevent_destroy = true }
}
