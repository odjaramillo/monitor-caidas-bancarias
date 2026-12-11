variable "name" {
  description = "Name of the Vercel project."
  type        = string
}

variable "github_repository" {
  description = "Repository that Vercel builds, as owner/name."
  type        = string
}

variable "api_url" {
  description = "Public URL of the API. The browser sends the reports there."
  type        = string
}

variable "sentry_dsn" {
  description = "Sentry DSN of the web project. Empty: the variable is not defined."
  type        = string
  default     = ""
  sensitive   = true
}

variable "turnstile_site_key" {
  description = "Cloudflare Turnstile site key, public. Empty: the variable is not defined."
  type        = string
  default     = ""
}
