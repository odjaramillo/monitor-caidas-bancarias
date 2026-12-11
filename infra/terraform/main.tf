module "vercel" {
  source = "./modules/vercel"

  name               = "monitor-caidas-bancarias"
  github_repository  = var.github_repository
  api_url            = var.api_url
  sentry_dsn         = var.sentry_dsn_web
  turnstile_site_key = var.turnstile_site_key
}

module "render" {
  source = "./modules/render"

  name                 = "monitor-caidas-bancarias"
  github_repository    = var.github_repository
  environment_id       = var.render_environment_id
  cors_origin          = var.web_url
  database_url         = var.database_url
  redis_url            = var.redis_url
  sentry_dsn           = var.sentry_dsn_api
  metrics_token        = var.metrics_token
  turnstile_secret_key = var.turnstile_secret_key
}
