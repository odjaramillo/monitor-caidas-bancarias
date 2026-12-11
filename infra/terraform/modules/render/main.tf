# The API and its worker: one Docker container on the free plan (D1, D5).
# apps/api/Dockerfile builds the image. The build context is the repository root.

locals {
  # The names are the ones of docs/contenedor.md. PORT and HOST keep their defaults.
  env_vars = merge(
    {
      CORS_ORIGIN  = { value = var.cors_origin }
      DATABASE_URL = { value = var.database_url }
    },
    var.redis_url == "" ? {} : { REDIS_URL = { value = var.redis_url } },
    var.sentry_dsn == "" ? {} : { SENTRY_DSN = { value = var.sentry_dsn } },
    var.metrics_token == "" ? {} : { METRICS_TOKEN = { value = var.metrics_token } },
    var.turnstile_secret_key == "" ? {} : { TURNSTILE_SECRET_KEY = { value = var.turnstile_secret_key } },
  )
}

resource "render_web_service" "api" {
  name   = var.name
  plan   = var.plan
  region = var.region

  # The service belongs to a Render environment. Null: it has none.
  environment_id = var.environment_id

  health_check_path = "/health"

  runtime_source = {
    docker = {
      # Render stores dockerfile_path without "./". A path with "./" shows as a change in the plan.
      repo_url        = "https://github.com/${var.github_repository}"
      branch          = "main"
      dockerfile_path = "apps/api/Dockerfile"
      context         = "."
      # Auto-Deploy is off. The CI job `deploy` calls the Deploy Hook (D23).
      auto_deploy = false
    }
  }

  env_vars = local.env_vars

  # Destroying the resource deletes the service. A destroy must be a deliberate edit of this line.
  lifecycle {
    prevent_destroy = true
  }
}
