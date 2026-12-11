# Both tokens come from variables. No token has a default value.

provider "vercel" {
  api_token = var.vercel_api_token
  team      = var.vercel_team
}

provider "render" {
  api_key  = var.render_api_key
  owner_id = var.render_owner_id

  # Render deploys the API only from the CI job `deploy`, with its Deploy Hook (D23).
  # A change of settings or variables must not start a deploy by itself.
  skip_deploy_after_service_update = true
}
