data "aws_partition" "current" {}

locals {
  site_url             = "https://${module.cloudfront.cloudfront_distribution_domain_name}"
  origin_verify_header = "X-Origin-Verify"

  # Created by hand with `aws ssm put-parameter` so the value never passes
  # through Terraform code or state.
  google_client_secret_arn = "arn:aws:ssm:${var.aws_region}:${data.aws_caller_identity.current.account_id}:parameter/${var.service_name}/dev/google-client-secret"

  web_function_region = "ap-northeast-1"
  web_function_name   = "${var.service_name}-dev-api"
  web_function_role   = "${var.service_name}-api-lambda"
  ssm_prefix          = "/${var.service_name}/dev"
  account_id          = data.aws_caller_identity.current.account_id
}

# Contract between Terraform and the Serverless stack. Secret values are not
# published here; the function reads its SecureStrings from SSM at startup.
resource "aws_ssm_parameter" "web_function_contract" {
  for_each = {
    "lambda-role-arn"        = aws_iam_role.web_function.arn
    "site-url"               = local.site_url
    "albums-bucket"          = module.albums_bucket.s3_bucket_id
    "google-client-id"       = var.google_client_id
    "bootstrap-admin-emails" = var.bootstrap_admin_emails
  }

  name  = "${local.ssm_prefix}/${each.key}"
  type  = "String"
  value = each.value
}

# Shared secret that CloudFront sends to the API. Requests without it are
# rejected, so the endpoint cannot be used through another CloudFront.
resource "random_password" "origin_verify" {
  length  = 32
  special = false
}

resource "random_password" "session_secret" {
  length  = 64
  special = false
}

module "session_secret" {
  source  = "terraform-aws-modules/ssm-parameter/aws"
  version = "2.1.2"

  name        = "/${var.service_name}/dev/session-secret"
  description = "Signing key for API session cookies"
  secure_type = true
  value       = random_password.session_secret.result
}

module "origin_verify_secret" {
  source  = "terraform-aws-modules/ssm-parameter/aws"
  version = "2.1.2"

  name        = "${local.ssm_prefix}/origin-verify-secret"
  description = "Shared secret CloudFront sends to the API in ${local.origin_verify_header}"
  secure_type = true
  value       = random_password.origin_verify.result
}

data "aws_iam_policy_document" "web_function_assume_role" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.${data.aws_partition.current.dns_suffix}"]
    }
  }
}

resource "aws_iam_role" "web_function" {
  name               = local.web_function_role
  description        = "Execution role for ${local.web_function_name}"
  assume_role_policy = data.aws_iam_policy_document.web_function_assume_role.json
}

data "aws_iam_policy_document" "web_function_runtime" {
  statement {
    sid       = "DsqlConnect"
    actions   = ["dsql:DbConnect"]
    resources = [module.dsql.cluster_arn]
  }

  statement {
    sid       = "AlbumsList"
    actions   = ["s3:ListBucket"]
    resources = [module.albums_bucket.s3_bucket_arn]
  }

  statement {
    sid       = "AlbumsObjects"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${module.albums_bucket.s3_bucket_arn}/*"]
  }

  statement {
    sid     = "ReadSecrets"
    actions = ["ssm:GetParameters"]
    resources = [
      module.session_secret.ssm_parameter_arn,
      module.origin_verify_secret.ssm_parameter_arn,
      local.google_client_secret_arn,
    ]
  }

  statement {
    sid     = "WriteLogs"
    actions = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [
      "arn:${data.aws_partition.current.partition}:logs:${local.web_function_region}:${local.account_id}:log-group:/aws/lambda/web/${local.web_function_name}:*",
      "arn:${data.aws_partition.current.partition}:logs:${local.web_function_region}:${local.account_id}:log-group:/aws/lambda/web/${local.web_function_name}.local:*",
    ]
  }
}

resource "aws_iam_role_policy" "web_function_runtime" {
  name   = "${local.web_function_role}-runtime"
  role   = aws_iam_role.web_function.id
  policy = data.aws_iam_policy_document.web_function_runtime.json
}
