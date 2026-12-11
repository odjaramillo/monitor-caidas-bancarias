output "vercel_project_id" {
  description = "ID of the Vercel project."
  value       = module.vercel.project_id
}

output "render_service_url" {
  description = "URL of the API on Render."
  value       = module.render.url
}
