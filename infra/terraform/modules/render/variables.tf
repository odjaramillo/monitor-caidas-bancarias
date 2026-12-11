variable "name" {
  description = "Name of the Render service."
  type        = string
}

variable "github_repository" {
  description = "Repository that Render builds, as owner/name."
  type        = string
}

variable "region" {
  description = "Render region. Supabase and Upstash are in the same one, Oregon."
  type        = string
  default     = "oregon"
}

variable "plan" {
  description = "Render plan. The free plan is D5."
  type        = string
  default     = "free"
}

variable "environment_id" {
  description = "Render environment ID (evm-...). Null: the service has none."
  type        = string
  default     = null
}

variable "cors_origin" {
  description = "Origin of the frontend, for CORS_ORIGIN."
  type        = string
}

variable "database_url" {
  description = "DATABASE_URL: the PostgreSQL URL of the API."
  type        = string
  sensitive   = true
}

variable "redis_url" {
  description = "REDIS_URL. Empty: the variable is not defined."
  type        = string
  default     = ""
  sensitive   = true
}

variable "sentry_dsn" {
  description = "SENTRY_DSN. Empty: the variable is not defined."
  type        = string
  default     = ""
  sensitive   = true
}

variable "metrics_token" {
  description = "METRICS_TOKEN: the bearer token of GET /metrics. Empty: the variable is not defined."
  type        = string
  default     = ""
  sensitive   = true
}

variable "turnstile_secret_key" {
  description = "TURNSTILE_SECRET_KEY: the Cloudflare Turnstile secret. Empty: the variable is not defined."
  type        = string
  default     = ""
  sensitive   = true
}
