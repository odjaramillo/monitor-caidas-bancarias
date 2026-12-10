# 13. Infraestructura como código

La infraestructura como código es opcional en el enunciado (p. 3). Hoy el repositorio no tiene
archivos de Terraform. Las plataformas de producción se configuran a mano en cada panel, y esa
configuración todavía no se puede revisar en un PR ni recrear desde el repositorio.

[PENDIENTE: se completa al integrar #63 y #64. Esta sección describe el estado de hoy. Cuando existan los
archivos de Terraform, reemplaza la tabla "Lo que viene" por los archivos reales y qué recurso define
cada uno.]

## Lo que ya está como código

Estos archivos sí se versionan y describen una parte de la infraestructura de forma declarativa:

| Archivo                                                  | Qué define                                                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [`apps/api/Dockerfile`](../../apps/api/Dockerfile)       | La imagen de la API: etapas, usuario, puerto y comando de arranque (sección 6)                  |
| [`compose.yaml`](../../compose.yaml)                     | PostgreSQL 17 y Redis 7 locales, con sus volúmenes y chequeos de salud. Solo desarrollo         |
| [`.github/workflows/`](../../.github/workflows/)         | El pipeline: CI, despliegue de la API, pruebas de mutación y métricas del proceso (sección 9)   |
| [`.github/dependabot.yml`](../../.github/dependabot.yml) | Las actualizaciones mensuales de dependencias y Actions                                         |
| [`apps/web/vercel.json`](../../apps/web/vercel.json)     | El `rewrite` de `/api/status` hacia la API de Render, que usa la CDN de Vercel como caché (D26) |
| [`apps/api/migrations/`](../../apps/api/migrations)      | El esquema de PostgreSQL, como SQL versionado (D18)                                             |

## Lo que se configura a mano

| Recurso                                         | Dónde vive hoy                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| Proyecto de Vercel                              | Panel de Vercel: dominio, despliegue de `main`, variables `PUBLIC_*`                  |
| Servicio de Render                              | Panel de Render: Docker, Auto-Deploy apagado (D23), variables de la API y Deploy Hook |
| Proyecto de Supabase                            | Panel de Supabase: la base y su pooler, en la región Oregon                           |
| Base de Upstash                                 | Panel de Upstash: el Redis de los límites                                             |
| Proyectos de Sentry y monitor de Better Stack   | Paneles de cada servicio                                                              |
| Protección de `main` y secretos del repositorio | Configuración de GitHub (D14, D23)                                                    |

Las credenciales de las plataformas viven bajo una cuenta del equipo, con su contraseña y su 2FA en un gestor
compartido (D13). Ninguna está en el repositorio.

## Lo que viene

Dos issues abiertos definen el trabajo. Los criterios son los del tracker; ninguno está cumplido todavía.

| Issue                                 | Qué debe definir                                                                      | Estado                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------- |
| #63, Vercel y Render con Terraform    | El proyecto de Vercel y el servicio de Render, con sus variables sin valores secretos | [PENDIENTE: se completa al integrar #63] |
| #64, Supabase y Upstash con Terraform | El proyecto de Supabase y la base de Upstash, con el mismo manejo de estado que #63   | [PENDIENTE: se completa al integrar #64] |

Los dos issues piden además:

- El estado de Terraform no se versiona, porque guarda secretos. Dónde vive el estado se registra en
  [decisiones](../decisiones.md). [PENDIENTE: se completa al integrar #63.]
- `terraform plan` contra la infraestructura real no muestra cambios. [PENDIENTE: se completa al
  integrar #63 y #64.]

Fuentes: [requisitos](../requisitos.md) (E15), [decisiones](../decisiones.md) (D13, D14, D18, D23, D26)
y [arquitectura](../arquitectura.md).
