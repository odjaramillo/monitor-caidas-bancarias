# 13. Infraestructura como código

La infraestructura como código es opcional en el enunciado (p. 3). Terraform define el proyecto de Vercel y el
servicio de Render en [`infra/terraform`](../../infra/terraform/README.md) (#63, D28). Supabase y Upstash se
siguen configurando a mano en sus paneles hasta #64.

El 2026-12-10 se corrió el primer `terraform plan` contra la infraestructura real. Dio 2 por importar, 1 por
agregar, 2 por cambiar y 0 por destruir. Las diferencias reales eran el entorno del servicio de Render, las
variables `METRICS_TOKEN` y `TURNSTILE_SECRET_KEY`, el nombre del framework de Vercel, la ruta del Dockerfile y la
variable `PUBLIC_TURNSTILE_SITE_KEY`. Los módulos ya las declaran. No se aplicó nada.

El segundo `plan` real, ya con los módulos corregidos, dio 2 por importar, 1 por agregar, 1 por cambiar y 0 por
destruir. El proyecto de Vercel salió como un `import` sin cambios, así que `ignore_changes` funcionó. El servicio
de Render salió con un solo cambio, `env_vars`, y el propio plan dice «The value is unchanged»: el proveedor solo
marca esos valores como sensibles. Lo que se agrega son las variables de Vercel, que el proveedor no puede importar.

[PENDIENTE: la integración de #64 y un primer `apply`, que corre Oscar con sus credenciales. Hoy no se aplicó nada.]

## Lo que ya está como código

Estos archivos sí se versionan y describen una parte de la infraestructura de forma declarativa:

| Archivo                                                                    | Qué define                                                                                              |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`apps/api/Dockerfile`](../../apps/api/Dockerfile)                         | La imagen de la API: etapas, usuario, puerto y comando de arranque (sección 6)                          |
| [`compose.yaml`](../../compose.yaml)                                       | PostgreSQL 17 y Redis 7 locales, con sus volúmenes y chequeos de salud. Solo desarrollo                 |
| [`.github/workflows/`](../../.github/workflows/)                           | El pipeline: CI, despliegue de la API, pruebas de mutación y métricas del proceso (sección 9)           |
| [`.github/dependabot.yml`](../../.github/dependabot.yml)                   | Las actualizaciones mensuales de dependencias y Actions                                                 |
| [`apps/web/vercel.json`](../../apps/web/vercel.json)                       | El `rewrite` de `/api/status` hacia la API de Render, que usa la CDN de Vercel como caché (D26)         |
| [`apps/api/migrations/`](../../apps/api/migrations)                        | El esquema de PostgreSQL, como SQL versionado (D18)                                                     |
| [`infra/terraform/`](../../infra/terraform)                                | El proyecto de Vercel y el servicio de Render, con un `import` de cada recurso que ya existe (#63, D28) |
| [`.github/workflows/terraform.yml`](../../.github/workflows/terraform.yml) | Revisa el formato y la validez de Terraform. Corre `plan` solo si están los secretos, y nunca aplica    |

## Lo que se configura a mano

| Recurso                                         | Dónde vive hoy                                                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Proyecto de Vercel                              | Panel de Vercel: dominio, despliegue de `main`, variables `PUBLIC_*`. Terraform lo describe, pero no se aplicó                  |
| Servicio de Render                              | Panel de Render: Docker, Auto-Deploy apagado (D23), variables de la API y Deploy Hook. Terraform lo describe, pero no se aplicó |
| Proyecto de Supabase                            | Panel de Supabase: la base y su pooler, en la región Oregon                                                                     |
| Base de Upstash                                 | Panel de Upstash: el Redis de los límites                                                                                       |
| Proyectos de Sentry y monitor de Better Stack   | Paneles de cada servicio                                                                                                        |
| Protección de `main` y secretos del repositorio | Configuración de GitHub (D14, D23)                                                                                              |

Las credenciales de las plataformas viven bajo una cuenta del equipo, con su contraseña y su 2FA en un gestor
compartido (D13). Ninguna está en el repositorio.

## Lo que viene

Dos issues definen el trabajo. Los criterios son los del tracker.

| Issue                                 | Qué debe definir                                                                      | Estado                                                                                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #63, Vercel y Render con Terraform    | El proyecto de Vercel y el servicio de Render, con sus variables sin valores secretos | El código está integrado. El segundo `plan` real solo muestra los `import`, las variables de Vercel por crear y la marca de sensible de Render. [PENDIENTE: un primer `apply`] |
| #64, Supabase y Upstash con Terraform | El proyecto de Supabase y la base de Upstash, con el mismo manejo de estado que #63   | [PENDIENTE: se completa al integrar #64]                                                                                                                                       |

Los dos issues piden además:

- El estado de Terraform no se versiona, porque guarda secretos. Vive en un archivo local fuera del repositorio
  y se registra en [decisiones](../decisiones.md) (D28).
- `terraform plan` contra la infraestructura real no muestra cambios reales: el segundo `plan` solo trae los `import`,
  las variables de Vercel por crear y la marca de sensible de Render (#63). [PENDIENTE: definir Supabase y Upstash (#64).]

Fuentes: [requisitos](../requisitos.md) (E15), [decisiones](../decisiones.md) (D13, D14, D18, D23, D26, D28),
[arquitectura](../arquitectura.md) y [`infra/terraform/README.md`](../../infra/terraform/README.md).
