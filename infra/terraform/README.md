# Infraestructura como código

Terraform define el proyecto de Vercel y el servicio de Render (requisito E15, #63). Supabase y
Upstash entran en #64. El estado de Terraform no se versiona: dónde vive está en la decisión D28 de
[`docs/decisiones.md`](../../docs/decisiones.md).

Esta carpeta describe lo que ya existe. Terraform no crea la infraestructura desde cero: la adopta
con bloques `import` y, desde ahí, un cambio en la plataforma pasa por un PR.

## Qué hay

| Archivo o carpeta          | Qué hace                                                                      |
| -------------------------- | ----------------------------------------------------------------------------- |
| `versions.tf`              | Versión de Terraform, proveedores y backend local                             |
| `providers.tf`             | Configura Vercel y Render con sus credenciales                                |
| `variables.tf`             | Cada secreto y cada identificador es una variable sin valor                   |
| `main.tf`                  | Llama a un módulo por plataforma                                              |
| `imports.tf`               | Adopta el proyecto y el servicio que ya existen                               |
| `outputs.tf`               | Datos públicos: el ID del proyecto y la URL de la API                         |
| `terraform.tfvars.example` | Plantilla de los valores. Se copia a `terraform.tfvars`, que git ignora       |
| `modules/vercel`           | Proyecto del frontend (raíz `apps/web`, SvelteKit) y sus variables de entorno |
| `modules/render`           | Servicio de la API (Docker, plan gratuito, Oregon, `/health`) y sus variables |

Los secretos no tienen valor en el código: `database_url`, `redis_url`, `sentry_dsn_api`,
`sentry_dsn_web`, `metrics_token`, `turnstile_secret_key` y las dos credenciales son variables con
`sensitive = true`. Las URL públicas tienen su valor por defecto, porque ya están en el README.
`turnstile_site_key` también es pública: el navegador la recibe.

## Variables opcionales

Si la plataforma ya usa una de estas variables, llena su valor aquí. Si no, el `plan` propone un cambio.

| Variable                | Qué define                                                        | Vacía o `null`               |
| ----------------------- | ----------------------------------------------------------------- | ---------------------------- |
| `vercel_team`           | ID (`team_...`) o slug del equipo de Vercel                       | La cuenta personal           |
| `render_environment_id` | ID del entorno de Render (`evm-...`) al que pertenece el servicio | El servicio no tiene entorno |
| `redis_url`             | `REDIS_URL` en Render                                             | La variable no se define     |
| `sentry_dsn_api`        | `SENTRY_DSN` en Render                                            | La variable no se define     |
| `sentry_dsn_web`        | `PUBLIC_SENTRY_DSN` en Vercel                                     | La variable no se define     |
| `metrics_token`         | `METRICS_TOKEN` en Render: el token de `GET /metrics`             | La variable no se define     |
| `turnstile_secret_key`  | `TURNSTILE_SECRET_KEY` en Render                                  | La variable no se define     |
| `turnstile_site_key`    | `PUBLIC_TURNSTILE_SITE_KEY` en Vercel, solo en Production         | La variable no se define     |

`vercel_team` solo hace falta si el token no ve el proyecto en su cuenta por defecto. Un proyecto dentro de un
equipo se lee bien sin él, si el token lo alcanza. Si pones un equipo que el token no puede leer, el proveedor
falla con `team_unauthorized`: en ese caso déjalo vacío.

## Agregar una plataforma (#64)

1. Crea `modules/<plataforma>` con sus `versions.tf`, `variables.tf`, `main.tf` y `outputs.tf`, como los dos
   que existen.
2. Agrega su proveedor en `versions.tf` y su bloque en `providers.tf`.
3. Agrega sus variables en `variables.tf`, sin valor si son secretos, y su llamada en `main.tf`.
4. Agrega su `import` en `imports.tf` si el recurso ya existe.
5. Agrega sus nombres a `terraform.tfvars.example` y, si el CI debe leerlos, a los secretos de
   `.github/workflows/terraform.yml`.

## Primera vez

Hace falta Terraform 1.9 o más nuevo, o Docker (ver abajo).

```sh
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars   # llena los valores
mkdir -p ~/.local/state/monitor-caidas-bancarias
terraform init -backend-config="path=$HOME/.local/state/monitor-caidas-bancarias/terraform.tfstate"
terraform plan
```

Con las variables opcionales que la plataforma ya tiene, llenas, el `plan` local muestra los dos `import`, la variable
de Vercel por crear (ver abajo) y un cambio en `env_vars` de Render. Ese cambio dice «The value is unchanged»: el
proveedor solo marca esos valores como sensibles. Léelo antes de aplicar:

- Si el servicio de Render o el proyecto de Vercel muestran un cambio, la plataforma manda: copia su
  valor real al módulo hasta que el `plan` no muestre cambios. No apliques un cambio que no entiendes.
- El `plan` muestra una variable de Vercel por crear (`vercel_project_environment_variables`).
  El proveedor no puede importarlas, y Vercel puede rechazar una variable que ya existe. Si `terraform apply` falla por eso, borra
  `PUBLIC_API_URL`, `PUBLIC_STATUS_URL`, `PUBLIC_SENTRY_DSN` y `PUBLIC_TURNSTILE_SITE_KEY` en Vercel (Settings, Environment Variables)
  y corre `terraform apply` otra vez: las crea con los mismos valores. Después, el `plan` no muestra
  cambios.
- El proyecto de Vercel ignora `manage_deployment_protection`, `manage_passport` y `manage_trusted_sources`:
  el `import` los pone en `true` y el módulo los deja en `false` a propósito, porque Terraform no es dueño de la
  protección. Si un `plan` real todavía muestra un cambio en ellos, revisa `ignore_changes` en `modules/vercel/main.tf`.
- `apply` no despliega la API. Render solo despliega desde el job `deploy` del CI (D23).
- `prevent_destroy` protege el proyecto y el servicio: `terraform destroy` falla a propósito.

Sin Terraform instalado, corre el mismo comando dentro de un contenedor:

```sh
docker run --rm -it --user "$(id -u):$(id -g)" -v "$PWD:/w" -v "$HOME/.local/state/monitor-caidas-bancarias:/state" \
  -w /w hashicorp/terraform:1.17.3 init -backend-config="path=/state/terraform.tfstate"
```

Después del `init`, usa el mismo comando con `plan` o `apply` en vez de `init -backend-config=...`.

## Revisión en el CI

`.github/workflows/terraform.yml` corre cuando cambia esta carpeta:

- En cada PR y en cada push a `main`: `terraform fmt -check`, `terraform init -backend=false` y
  `terraform validate`. No necesitan credenciales.
- En cada push a `main` y a mano desde Actions, solo si los secretos del repositorio existen:
  `terraform plan`. Falla si el `plan` propone algo distinto de adoptar lo que ya existe: es la
  señal de que alguien cambió la plataforma a mano. Ignora un cambio cuyo valor es el mismo antes y después, como la marca de sensible de `env_vars` en Render. No revisa las variables de Vercel, porque el
  proveedor no las importa y el estado del CI está vacío: ese cambio solo lo ve un `plan` local. Si falta un secreto, el paso lo avisa y se salta.
- `apply` no corre en el CI nunca. Lo corre una persona, desde su máquina.

Los secretos del repositorio son `VERCEL_API_TOKEN`, `RENDER_API_KEY`, `RENDER_OWNER_ID`,
`VERCEL_PROJECT_ID`, `RENDER_SERVICE_ID` y `DATABASE_URL`. `REDIS_URL`, `SENTRY_DSN`, `PUBLIC_SENTRY_DSN`,
`VERCEL_TEAM`, `RENDER_ENVIRONMENT_ID`, `METRICS_TOKEN`, `TURNSTILE_SECRET_KEY` y `PUBLIC_TURNSTILE_SITE_KEY` son
opcionales: si la plataforma ya los tiene, el `plan` los necesita para no ver una diferencia. Un secreto vacío
cuenta como ausente.
