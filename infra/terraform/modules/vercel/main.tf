# The frontend: a static SvelteKit site (D3). The rewrite of /api/status is in apps/web/vercel.json.

resource "vercel_project" "web" {
  name           = var.name
  framework      = "sveltekit-1"
  root_directory = "apps/web"

  git_repository = {
    type              = "github"
    repo              = var.github_repository
    production_branch = "main"
  }

  # Vercel detects the install command, the build command and the output directory.
  # The protection of the previews stays as it is in Vercel: Terraform does not own it.
  manage_deployment_protection = false
  manage_passport              = false
  manage_trusted_sources       = false

  # Destroying the resource deletes the project. A destroy must be a deliberate edit of this line.
  lifecycle {
    prevent_destroy = true

    # The import sets these three attributes to true. The module sets them to false on purpose.
    # Terraform ignores them, so a plan after the import shows no update.
    ignore_changes = [
      manage_deployment_protection,
      manage_passport,
      manage_trusted_sources,
    ]
  }
}

locals {
  # The target of every variable except the Turnstile site key.
  targets = ["production", "preview"]

  # The names are the ones of apps/web/src/env.ts. The DSN is public in the browser,
  # so Vercel does not need to hide it. Terraform still hides it, because it is a variable with sensitive = true.
  variables = concat(
    [
      { key = "PUBLIC_API_URL", value = var.api_url, target = local.targets },
      { key = "PUBLIC_STATUS_URL", value = "/api/status", target = local.targets },
    ],
    var.sentry_dsn == "" ? [] : [{ key = "PUBLIC_SENTRY_DSN", value = var.sentry_dsn, target = local.targets }],
    # The Cloudflare widget accepts only the production hostname, so the key has no preview target.
    var.turnstile_site_key == "" ? [] : [{ key = "PUBLIC_TURNSTILE_SITE_KEY", value = var.turnstile_site_key, target = ["production"] }],
  )
}

# The provider cannot import this resource. The first apply can fail on a variable that exists.
# See infra/terraform/README.md.
resource "vercel_project_environment_variables" "web" {
  project_id = vercel_project.web.id

  variables = [
    for variable in local.variables : {
      key       = variable.key
      value     = variable.value
      target    = variable.target
      sensitive = false
    }
  ]
}
