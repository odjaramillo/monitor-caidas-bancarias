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
`sentry_dsn_web` y las dos credenciales son variables con `sensitive = true`. Las URL públicas
tienen su valor por defecto, porque ya están en el README.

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

El `plan` debe mostrar los dos `import`. Léelo antes de aplicar:

- Si el servicio de Render o el proyecto de Vercel muestran un cambio, la plataforma manda: copia su
  valor real al módulo hasta que el `plan` no muestre cambios. No apliques un cambio que no entiendes.
- El `plan` muestra una variable de Vercel por crear (`vercel_project_environment_variables`).
  El proveedor no puede importarlas, y Vercel puede rechazar una variable que ya existe. Si `terraform apply` falla por eso, borra
  `PUBLIC_API_URL`, `PUBLIC_STATUS_URL` y `PUBLIC_SENTRY_DSN` en Vercel (Settings, Environment Variables)
  y corre `terraform apply` otra vez: las crea con los mismos valores. Después, el `plan` no muestra
  cambios.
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
  señal de que alguien cambió la plataforma a mano. No revisa las variables de Vercel, porque el
  proveedor no las importa y el estado del CI está vacío: ese cambio solo lo ve un `plan` local. Si falta un secreto, el paso lo avisa y se salta.
- `apply` no corre en el CI nunca. Lo corre una persona, desde su máquina.

Los secretos del repositorio son `VERCEL_API_TOKEN`, `RENDER_API_KEY`, `RENDER_OWNER_ID`,
`VERCEL_PROJECT_ID`, `RENDER_SERVICE_ID` y `DATABASE_URL`. `REDIS_URL`, `SENTRY_DSN`, `PUBLIC_SENTRY_DSN` y
`VERCEL_TEAM` son opcionales: si la plataforma ya los tiene, el `plan` los necesita para no ver una
diferencia.
