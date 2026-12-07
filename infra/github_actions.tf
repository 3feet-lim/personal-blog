locals {
  github_repository   = "3feet-lim/personal-blog"
  ecs_api_service_arn = "arn:aws:ecs:${var.aws_region}:${data.aws_caller_identity.current.account_id}:service/${module.ecs_cluster.name}/${local.api_name}"

  serverless_stack_name  = "${var.service_name}-api-dev"
  web_function_arn       = "arn:${data.aws_partition.current.partition}:lambda:${local.web_function_region}:${local.account_id}:web-function/${local.web_function_name}"
  web_function_log_group = "arn:${data.aws_partition.current.partition}:logs:${local.web_function_region}:${local.account_id}:log-group:/aws/lambda/web/${local.web_function_name}"
  serverless_bucket_arn  = "arn:${data.aws_partition.current.partition}:s3:::serverless-framework-deployments-${local.web_function_region}-*"
}

# Deploy role for GitHub Actions. The account already has the GitHub OIDC
# provider (token.actions.githubusercontent.com), so it is reused, not created.
module "github_actions_role" {
  source  = "terraform-aws-modules/iam/aws//modules/iam-role"
  version = "6.8.2"

  name            = "${var.service_name}-github-actions"
  use_name_prefix = false

  enable_github_oidc = true
  # Only pushes to main, and jobs that run in the release-dev environment, can
  # assume the role. A job with `environment:` gets an environment subject
  # instead of the branch one.
  oidc_subjects = [
    "repo:${local.github_repository}:ref:refs/heads/main",
    "repo:${local.github_repository}:environment:release-dev",
  ]

  create_inline_policy = true
  inline_policy_permissions = {
    EcrLogin = {
      actions   = ["ecr:GetAuthorizationToken"]
      resources = ["*"]
    }
    EcrPush = {
      actions = [
        "ecr:BatchCheckLayerAvailability",
        "ecr:BatchGetImage",
        "ecr:CompleteLayerUpload",
        "ecr:GetDownloadUrlForLayer",
        "ecr:InitiateLayerUpload",
        "ecr:PutImage",
        "ecr:UploadLayerPart",
      ]
      resources = [module.ecr_api.repository_arn]
    }
    EcsTaskDefinition = {
      # These actions do not support resource-level permissions.
      actions   = ["ecs:DescribeTaskDefinition", "ecs:RegisterTaskDefinition"]
      resources = ["*"]
    }
    EcsService = {
      actions   = ["ecs:DescribeServices", "ecs:UpdateService"]
      resources = [local.ecs_api_service_arn]
    }
    PassTaskRoles = {
      actions   = ["iam:PassRole"]
      resources = [module.ecs_api.task_exec_iam_role_arn, module.ecs_api.tasks_iam_role_arn]
      condition = [{
        test     = "StringEquals"
        variable = "iam:PassedToService"
        values   = ["ecs-tasks.amazonaws.com"]
      }]
    }
    FrontendList = {
      actions   = ["s3:ListBucket"]
      resources = [module.frontend_bucket.s3_bucket_arn]
    }
    FrontendObjects = {
      actions   = ["s3:DeleteObject", "s3:PutObject"]
      resources = ["${module.frontend_bucket.s3_bucket_arn}/*"]
    }
    ServerlessStack = {
      actions = [
        "cloudformation:CreateChangeSet",
        "cloudformation:CreateStack",
        "cloudformation:DeleteChangeSet",
        "cloudformation:DescribeChangeSet",
        "cloudformation:DescribeStackEvents",
        "cloudformation:DescribeStackResource",
        "cloudformation:DescribeStackResources",
        "cloudformation:DescribeStacks",
        "cloudformation:ExecuteChangeSet",
        "cloudformation:GetTemplate",
        "cloudformation:ListStackResources",
        "cloudformation:UpdateStack",
      ]
      resources = [
        "arn:${data.aws_partition.current.partition}:cloudformation:${local.web_function_region}:${local.account_id}:stack/${local.serverless_stack_name}/*",
        "arn:${data.aws_partition.current.partition}:cloudformation:${local.web_function_region}:${local.account_id}:changeSet/*/*",
      ]
    }
    ServerlessValidateTemplate = {
      actions   = ["cloudformation:ValidateTemplate"]
      resources = ["*"]
    }
    ServerlessDeploymentBucket = {
      actions   = ["s3:*"]
      resources = [local.serverless_bucket_arn, "${local.serverless_bucket_arn}/*"]
    }
    WebFunction = {
      actions = [
        "lambda:CreateWebFunction",
        "lambda:CreateWebFunctionEndpoint",
        "lambda:CreateWebFunctionRevision",
        "lambda:DeleteResourcePolicy",
        "lambda:DeleteWebFunction",
        "lambda:DeleteWebFunctionEndpoint",
        "lambda:DeleteWebFunctionRevision",
        "lambda:GetResourcePolicy",
        "lambda:GetWebFunction",
        "lambda:GetWebFunctionEndpoint",
        "lambda:GetWebFunctionRevision",
        "lambda:ListTags",
        "lambda:ListWebFunctionEndpoints",
        "lambda:ListWebFunctionRevisions",
        "lambda:PutResourcePolicy",
        "lambda:TagResource",
        "lambda:UntagResource",
        "lambda:UpdateWebFunctionEndpoint",
      ]
      resources = [local.web_function_arn, "${local.web_function_arn}/*"]
    }
    WebFunctionList = {
      actions   = ["lambda:ListWebFunctions"]
      resources = ["*"]
    }
    WebFunctionLogGroups = {
      actions = [
        "logs:CreateLogGroup",
        "logs:DeleteLogGroup",
        "logs:DescribeLogGroups",
        "logs:PutRetentionPolicy",
        "logs:TagResource",
        "logs:UntagResource",
      ]
      resources = [local.web_function_log_group, "${local.web_function_log_group}:*", "${local.web_function_log_group}.local", "${local.web_function_log_group}.local:*"]
    }
    PassWebFunctionRole = {
      actions   = ["iam:PassRole"]
      resources = [aws_iam_role.web_function.arn]
      condition = [{
        test     = "StringEquals"
        variable = "iam:PassedToService"
        values   = ["lambda.amazonaws.com"]
      }]
    }
    ServerlessInputs = {
      actions = ["ssm:GetParameter"]
      resources = [
        "arn:${data.aws_partition.current.partition}:ssm:${var.aws_region}:${local.account_id}:parameter${local.ssm_prefix}/*",
        "arn:${data.aws_partition.current.partition}:ssm:${local.web_function_region}:${local.account_id}:parameter/serverless-framework/*",
      ]
    }
    IdentifyAccount = {
      actions   = ["sts:GetCallerIdentity"]
      resources = ["*"]
    }
    CloudFrontInvalidation = {
      actions   = ["cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"]
      resources = [module.cloudfront.cloudfront_distribution_arn]
    }
  }
}

output "github_actions_role_arn" {
  value = module.github_actions_role.arn
}
