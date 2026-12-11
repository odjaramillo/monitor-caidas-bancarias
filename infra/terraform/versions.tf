# Root module of the infrastructure as code (requirement E15).
# Each platform lives in its own module under modules/. A new platform adds a module,
# a provider here and its variables. It does not change the modules that exist.

terraform {
  required_version = ">= 1.9, < 2.0"

  required_providers {
    vercel = {
      source  = "vercel/vercel"
      version = "~> 5.31"
    }
    render = {
      source  = "render-oss/render"
      version = "~> 1.9"
    }
  }

  # The state holds secrets, so it never enters the repository (D28).
  # The path is not in the code: pass it at init time.
  #   terraform init -backend-config="path=$HOME/.local/state/monitor-caidas-bancarias/terraform.tfstate"
  backend "local" {}
}
