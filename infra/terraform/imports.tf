# The project and the service exist today. These blocks adopt them without recreating them.
# After the first apply, the state has them and the blocks do nothing.
# terraform plan must show the two imports, the Vercel variables to create, and no change or destroy.

import {
  to = module.vercel.vercel_project.web
  id = var.vercel_project_id
}

import {
  to = module.render.render_web_service.api
  id = var.render_service_id
}
