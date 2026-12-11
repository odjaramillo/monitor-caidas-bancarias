# Every secret and every account identifier is a variable without a value.
# A value reaches Terraform from terraform.tfvars (ignored by git) or from TF_VAR_<name>.
# See terraform.tfvars.example.

# Credentials

variable "vercel_api_token" {
  description = "Vercel API token."
  type        = string
  sensitive   = true
}

variable "render_api_key" {
  description = "Render API key."
  type        = string
  sensitive   = true
}

# Account identifiers

variable "vercel_team" {
  description = "Vercel team ID or slug. Null for a personal account."
  type        = string
  default     = null
}

variable "render_owner_id" {
  description = "Render workspace ID (tea-...) or user ID (usr-...)."
  type        = string
}

# Identifiers of the resources that exist today. The import blocks use them.

variable "vercel_project_id" {
  description = "ID of the Vercel project (prj_...), in the project settings."
  type        = string
}

variable "render_service_id" {
  description = "ID of the Render service (srv-...), in the service URL."
  type        = string
}

# Public settings. These values are in the README and in the browser, so they are not secret.

variable "github_repository" {
  description = "Repository that Vercel and Render build, as owner/name."
  type        = string
  default     = "odjaramillo/monitor-caidas-bancarias"
}

variable "api_url" {
  description = "Public URL of the API on Render."
  type        = string
  default     = "https://monitor-caidas-bancarias.onrender.com"
}

variable "web_url" {
  description = "Public URL of the frontend on Vercel. The API allows this origin in CORS."
  type        = string
  default     = "https://monitor-caidas-bancarias.vercel.app"
}

# Secret settings

variable "database_url" {
  description = "PostgreSQL URL of the API: the Supabase pooler URL."
  type        = string
  sensitive   = true
}

variable "redis_url" {
  description = "Redis URL of the API (rediss://). Empty: the API keeps its limits in memory."
  type        = string
  default     = ""
  sensitive   = true
}

variable "sentry_dsn_api" {
  description = "Sentry DSN of the api project. Empty: the API sends no error."
  type        = string
  default     = ""
  sensitive   = true
}

variable "sentry_dsn_web" {
  description = "Sentry DSN of the web project. Empty: the browser sends no error."
  type        = string
  default     = ""
  sensitive   = true
}
