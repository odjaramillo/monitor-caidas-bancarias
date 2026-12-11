# 10. Configuración y seguridad

La API lee su configuración del entorno en un solo lugar, `loadConfig` en [`apps/api/src/config.ts`](../../apps/api/src/config.ts), y una regla de ESLint impide leer `process.env` en otro módulo ([calidad](../calidad.md)). Solo se versiona [`.env.example`](../../.env.example), con valores vacíos o locales: `.env` está en [`.gitignore`](../../.gitignore) y en [`.dockerignore`](../../.dockerignore). Los valores de producción viven en las plataformas y en nada del repositorio. Este texto nombra cada variable y dónde se define, sin escribir ningún valor, DSN ni clave. El detalle de los controles, con la prueba de cada uno, está en [seguridad](../seguridad.md).

## Variables de entorno

### La API (Render)

Si falta `DATABASE_URL`, o una variable numérica no es válida, la API escribe el motivo y termina con código 1 antes de escuchar ([contenedor](../contenedor.md#variables-de-entorno)).

| Variable                                                                                                                                                                                                    | Qué hace                                                                                                                                                                | ¿Secreto? |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `DATABASE_URL`                                                                                                                                                                                              | URL de PostgreSQL: el pooler de Supabase en producción. Sin ella la API no arranca                                                                                      | Sí        |
| `CORS_ORIGIN`                                                                                                                                                                                               | Único origen que puede llamar a la API desde el navegador. Sin ella, CORS queda apagado                                                                                 | No        |
| `METRICS_TOKEN`                                                                                                                                                                                             | Token Bearer de `GET /metrics`, de 16 caracteres o más. Sin él, en producción la ruta no existe                                                                         | Sí        |
| `TURNSTILE_SECRET_KEY`                                                                                                                                                                                      | Clave secreta de Turnstile. Sin ella la API no verifica el CAPTCHA y avisa al arrancar                                                                                  | Sí        |
| `SENTRY_DSN`                                                                                                                                                                                                | DSN del proyecto `api` de Sentry. Sin él no envía errores                                                                                                               | Sí        |
| `REDIS_URL`                                                                                                                                                                                                 | Redis para los contadores de los límites. Opcional. El issue #178 dice que en producción no está definida                                                               | Sí        |
| `PORT`, `HOST`, `LOG_LEVEL`, `DB_POOL_MAX`, `STATUS_INTERVAL_MS`, `TRUST_PROXY_HOPS`, `RATE_LIMIT_IP_MAX`, `RATE_LIMIT_IP_WINDOW_SECONDS`, `RATE_LIMIT_DEVICE_WINDOW_SECONDS`, `RATE_LIMIT_FALLBACK_IP_MAX` | Ajustes con valor por defecto y rango validado. Los valores por defecto y los rangos están en [contenedor](../contenedor.md#variables-de-entorno). Render define `PORT` | No        |

`NODE_ENV=production` lo fija la imagen ([`Dockerfile`](../../apps/api/Dockerfile)) y `RENDER_GIT_COMMIT` la pone Render: ninguna se define a mano. `TRUST_PROXY_HOPS` vale 1 por defecto porque Render agrega un proxy delante de la API; con 0, todos los visitantes compartirían la IP del proxy.

### El frontend (Vercel)

SvelteKit lee estas variables al construir el sitio. El prefijo `PUBLIC_` las deja en el código que descarga el navegador, así que ninguna es un secreto ([`.env.example`](../../.env.example), [contenedor](../contenedor.md#variables-de-entorno)).

| Variable                    | Qué hace                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_API_URL`            | URL de la API: `POST /reports` y, sin `PUBLIC_STATUS_URL`, `GET /status`                                                         |
| `PUBLIC_STATUS_URL`         | Dónde pide el estado la pantalla. En Vercel es `/api/status`, el rewrite de [`apps/web/vercel.json`](../../apps/web/vercel.json) |
| `PUBLIC_SENTRY_DSN`         | DSN del proyecto `web` de Sentry. Sin él no envía errores                                                                        |
| `PUBLIC_SENTRY_RELEASE`     | Opcional: versión que lleva cada error                                                                                           |
| `PUBLIC_TURNSTILE_SITE_KEY` | Clave de sitio de Turnstile. Sin ella el formulario no manda token                                                               |

Las dos claves de Turnstile se ponen juntas: la del sitio en Vercel y la secreta en Render. Con solo la del sitio, los reportes pierden la defensa. Con solo la secreta, la API rechaza los reportes porque el formulario no manda token ([api](../api.md#verificación-de-turnstile)).

## Dónde vive cada secreto

| Lugar                                      | Qué guarda                                                                                                                                                                                              | Fuente                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Variables del servicio de Render           | `DATABASE_URL`, `METRICS_TOKEN`, `TURNSTILE_SECRET_KEY`, `SENTRY_DSN` y `CORS_ORIGIN`. Según Terraform, que declara los nombres sin los valores secretos y todavía no se aplicó                         | [contenedor](../contenedor.md#variables-de-entorno), [`modules/render`](../../infra/terraform/modules/render/main.tf) |
| Variables del proyecto de Vercel           | Según Terraform, que todavía no se aplicó: las `PUBLIC_*`, en Production y Preview. `PUBLIC_TURNSTILE_SITE_KEY` solo en Production: el widget de Cloudflare acepta solo el nombre de host de producción | [`modules/vercel`](../../infra/terraform/modules/vercel/main.tf)                                                      |
| Secretos del repositorio en GitHub Actions | `RENDER_DEPLOY_HOOK_URL`, el Deploy Hook de Render. El job `deploy` lo lee del entorno, nunca lo imprime y falla antes de llamar a Render si está vacío                                                 | [`ci.yml`](../../.github/workflows/ci.yml), [CI/CD](09-ci-cd.md#despliegue)                                           |
| Gestor de contraseñas compartido           | La contraseña y el 2FA de la cuenta del equipo, dueña de Vercel, Render, Supabase y Upstash (D13). La guía del panel de métricas dice guardar ahí el valor de `METRICS_TOKEN`                           | [decisiones](../decisiones.md), [observabilidad](../observabilidad.md#ver-la-api-desplegada)                          |
| Grafana Cloud                              | El token de `GET /metrics`, como autenticación Bearer del job que lee la API desplegada                                                                                                                 | [observabilidad](../observabilidad.md#ver-la-api-desplegada)                                                          |
| Equipo de quien aplica Terraform           | `terraform.tfvars` y el estado de Terraform, fuera del repositorio. El estado guarda `DATABASE_URL` y los demás secretos en texto plano (D28). `.gitignore` excluye `*.tfstate` y `*.tfvars`            | [decisiones](../decisiones.md), [`.gitignore`](../../.gitignore)                                                      |
| `.env` local                               | Los valores de desarrollo de cada persona. Ni git ni la imagen de Docker lo incluyen                                                                                                                    | [`.gitignore`](../../.gitignore), [`.dockerignore`](../../.dockerignore)                                              |

- **GitHub Actions solo tiene un secreto.** El 2026-12-11, `gh secret list` sobre el repositorio mostró solo `RENDER_DEPLOY_HOOK_URL`. El workflow [`terraform.yml`](../../.github/workflows/terraform.yml) lee otros 14 secretos para correr `plan`. Si falta alguno de seis (los tokens de Vercel y Render, el propietario de Render, el proyecto de Vercel, el servicio de Render y `DATABASE_URL`), omite el `plan` y deja un aviso. Hoy solo revisa el formato y la validez ([infraestructura como código](13-infraestructura-como-codigo.md)).
- **La imagen no lleva valores.** Los valores reales nunca van en la imagen: en producción viven en las variables del servicio de Render ([contenedor](../contenedor.md#variables-de-entorno)).
- **Cómo se evita que un secreto llegue al repositorio.** El job `secrets` de [`ci.yml`](../../.github/workflows/ci.yml) corre gitleaks sobre cada commit de todas las ramas y tags, y es un check requerido para fusionar en `main` ([CI/CD](09-ci-cd.md#etapas), [calidad](../calidad.md)).
- [PENDIENTE: la lista vigente de variables de los paneles de Render y Vercel. El repositorio solo prueba los nombres que declara Terraform, que no se aplicó. Quien administra los paneles confirma que cada variable de las tablas de arriba existe donde dice esta sección.]

## HTTPS

El código no impone HTTPS: lo imponen las plataformas, según su documentación. Nadie lo probó desde este repositorio ([seguridad](../seguridad.md#https-lo-imponen-vercel-y-render)).

- **Sitio, en Vercel.** La documentación de Vercel dice que cada despliegue se sirve por HTTPS. La CDN reenvía HTTP a HTTPS con un `308`, y Vercel envía `Strict-Transport-Security` por su cuenta. `vercel.json` no fija esa cabecera, porque una propia la reemplazaría.
- **API, en Render.** La documentación de Render dice que redirige todo HTTP a HTTPS y emite certificados TLS gratuitos y administrados. No menciona `Strict-Transport-Security`, así que la API la envía con `max-age=31536000`, sin `includeSubDomains` ni `preload`: el dominio `onrender.com` no es del equipo ([`security-headers.ts`](../../apps/api/src/security-headers.ts)).
- **Lo que sí está en el repositorio.** El destino del rewrite de `/api/status` es una URL `https://`, y una prueba lo fija ([`vercel-contract.test.js`](../../tooling/repo-contract/vercel-contract.test.js)).
- [PENDIENTE: comprobar con `curl -sI` sobre `http://` de cada host que la redirección llega. La comprobación del 2026-12-11 no la miró. Falta también mirar `GET /api/status` en el sitio: la API envía su `Strict-Transport-Security` de un año y el rewrite podría dejarlo pasar en lugar del de Vercel, de dos años.]
- [PENDIENTE: no se sabe si las conexiones a PostgreSQL y a Redis usan TLS. Depende de `DATABASE_URL` y de `REDIS_URL` en cada plataforma, y esos valores no están en el repositorio. Quien tiene acceso a los paneles lo confirma.]
- `PUBLIC_API_URL` no se valida: `apiBaseUrl` ([`status.ts`](../../apps/web/src/lib/status.ts)) acepta cualquier URL, sin exigir `https://`.

## Controles de seguridad de la API y el sitio

Estos son los controles que existen en `main`. [seguridad](../seguridad.md) los lista todos con la prueba de cada uno.

| Control                                | Qué frena                                                                                | Dónde está                                                                                                                                                          |
| -------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Un solo origen en CORS                 | Una página de otro sitio que lee las respuestas de la API desde el navegador             | [`app.ts`](../../apps/api/src/app.ts) y `CORS_ORIGIN`                                                                                                               |
| Entradas validadas con JSON Schema     | Campos de más, tipos cambiados y valores fuera de las listas cerradas                    | [`reports.ts`](../../apps/api/src/reports.ts) y las opciones de `ajv` en [`app.ts`](../../apps/api/src/app.ts)                                                      |
| SQL con parámetros y en un solo módulo | Inyección de SQL por un campo del reporte                                                | [`reports-repository.ts`](../../apps/api/src/reports-repository.ts) y una regla de [`eslint.config.js`](../../eslint.config.js)                                     |
| Límites por IP y por dispositivo       | Ráfagas de reportes desde una red o desde un dispositivo                                 | [`rate-limit-hook.ts`](../../apps/api/src/rate-limit-hook.ts) y [`rate-limiter.ts`](../../apps/api/src/rate-limiter.ts)                                             |
| CAPTCHA invisible de Turnstile         | Reportes enviados por programas, sin una persona                                         | [`turnstile-hook.ts`](../../apps/api/src/turnstile-hook.ts) y [`turnstile.ts`](../../apps/api/src/turnstile.ts)                                                     |
| Token en `GET /metrics`                | Que cualquiera lea las métricas internas                                                 | [`metrics.ts`](../../apps/api/src/metrics.ts)                                                                                                                       |
| Cabeceras de seguridad de la API       | Tipo de contenido adivinado, respuestas en un marco, fuga del origen y vuelta a HTTP     | [`security-headers.ts`](../../apps/api/src/security-headers.ts)                                                                                                     |
| Cabeceras de seguridad del sitio       | Los mismos ataques, sobre las páginas del sitio                                          | [`apps/web/vercel.json`](../../apps/web/vercel.json)                                                                                                                |
| Errores 5xx sin detalle                | Que un error revele una consulta SQL, una tabla o un código interno                      | [`errors.ts`](../../apps/api/src/errors.ts)                                                                                                                         |
| Sentry sin datos personales            | Que los errores envíen cabeceras, cookies, cuerpos o datos de la persona                 | [`error-reporter.ts`](../../apps/api/src/error-reporter.ts) y [`sentry.ts`](../../apps/web/src/lib/sentry.ts)                                                       |
| El reporte no guarda quién lo envía    | Que la base acumule direcciones IP o identificadores de dispositivo                      | `insertReport` en [`reports-repository.ts`](../../apps/api/src/reports-repository.ts)                                                                               |
| Imagen de la API sin root              | Que un fallo corra con permisos de root dentro del contenedor                            | `USER node` en el [`Dockerfile`](../../apps/api/Dockerfile)                                                                                                         |
| Dependencias y Actions                 | Una dependencia de producción con una vulnerabilidad alta o crítica; un tag que se mueve | [`audit-gate.js`](../../tooling/repo-contract/audit-gate.js), [`dependabot.yml`](../../.github/dependabot.yml) y las Actions fijadas por SHA ([CI/CD](09-ci-cd.md)) |

### Límites por IP y por dispositivo

Con los valores por defecto, una IP acepta 60 reportes en 15 minutos y un dispositivo acepta uno por par de bancos en 15 minutos. Pasar un límite devuelve `429` con `Retry-After` ([api](../api.md#límites)). Los contadores viven en Redis si `REDIS_URL` está definida. En producción no lo está, según #178, así que cada instancia cuenta en su memoria. Si Redis no responde, o Turnstile no responde, la API acepta el reporte con un máximo por IP más bajo, `RATE_LIMIT_FALLBACK_IP_MAX` (10 por defecto), y registra el fallo (D27, D29).

El identificador de dispositivo es un UUID que crea el navegador y se puede borrar o inventar. Por eso el límite por dispositivo no es la única defensa ([api](../api.md#identificador-del-dispositivo)).

### Turnstile

La API verifica el token del CAPTCHA antes de los límites: sin token, o con uno que Cloudflare rechaza, responde `403` y no guarda nada. Sin `TURNSTILE_SECRET_KEY`, no verifica y registra un aviso al arrancar (D29, [api](../api.md#verificación-de-turnstile)). Está implementado en el código y se probó en local con las claves de prueba públicas de Cloudflare: el formulario obtuvo el token, `POST /reports` respondió `201` y la pantalla mostró el mensaje de éxito ([seguridad](../seguridad.md#cabeceras-de-seguridad)).

Nadie lo probó de punta a punta en producción. [PENDIENTE: crear las claves de Turnstile, ponerlas juntas en Vercel (clave de sitio) y en Render (clave secreta) y probar un reporte real en el sitio desplegado. Lo hace quien tiene acceso a Cloudflare y a los paneles. Lo dice también [requisitos](../requisitos.md) (E13).]

### `GET /metrics`

La ruta exige `Authorization: Bearer <token>` y responde `401` sin él. En producción, sin `METRICS_TOKEN`, no existe y responde `404`. Solo trae cantidades agregadas, sin dispositivos, IP ni contenido de reportes. La API compara el SHA-256 del token con `timingSafeEqual`, y un token de menos de 16 caracteres detiene el arranque sin imprimir el valor ([api](../api.md#get-metrics), [observabilidad](../observabilidad.md)). El 2026-12-11 Grafana Cloud leyó la API desplegada con el token ([requisitos](../requisitos.md), E12).

### Cabeceras de seguridad

Las cabeceras de seguridad (#32) están en `main`. La API envía estas cuatro en todas sus respuestas, incluidos los errores, `GET /metrics` y el preflight de CORS: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` y `Strict-Transport-Security: max-age=31536000` ([`security-headers.ts`](../../apps/api/src/security-headers.ts)). El sitio envía `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` y `Permissions-Policy` sin cámara, micrófono ni ubicación ([`vercel.json`](../../apps/web/vercel.json)). Una prueba de contrato falla si desaparece una de las cuatro del sitio ([`vercel-contract.test.js`](../../tooling/repo-contract/vercel-contract.test.js)). La tabla completa, con el motivo de cada valor, está en [seguridad](../seguridad.md#cabeceras-de-seguridad).

- Se comprobó con una solicitud HEAD el 2026-12-11, sobre `GET /health` de la API y `GET /` del sitio. La API respondió `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: no-referrer` y `strict-transport-security: max-age=31536000`. El sitio respondió `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: strict-origin-when-cross-origin`, `strict-transport-security: max-age=63072000; includeSubDomains; preload` y `permissions-policy: camera=(), microphone=(), geolocation=()`. `vercel.json` no fija `Strict-Transport-Security`. El mensaje fijo de los 5xx no se comprobó en el despliegue ([seguridad](../seguridad.md#cabeceras-de-seguridad)).
- Ni el sitio ni la API envían `Content-Security-Policy`. El HTML que genera el sitio trae un `<script>` y atributos `style=` en línea, y una política rota detendría todos los reportes. [PENDIENTE: incluirla cuando se pruebe en una build local, con el formulario, Turnstile y Sentry cargados, sin una sola violación ([seguridad](../seguridad.md#content-security-policy-no-incluida)).]

## Lo que no cubre

Esta lista resume la sección «Lo que no cubre» de [seguridad](../seguridad.md#lo-que-no-cubre).

- CORS lo aplica el navegador y no frena a un script ni a `curl`. Contra el abuso están los límites y Turnstile.
- Los límites se pueden rodear con muchas IP. Ese ataque solo lo frena Turnstile, y Turnstile no está confirmado en producción.
- `GET /health` publica el commit desplegado. El CI lo necesita para distinguir un despliegue nuevo del anterior.
- El tamaño del cuerpo es el de Fastify: 1 MiB (`bodyLimit`), medido en `fastify@5.12.5`. La API no lo configura.
- No hay análisis estático de seguridad ni pruebas de penetración: ningún workflow corre CodeQL ni una herramienta parecida.
- [PENDIENTE: la protección contra denegación de servicio más allá de los límites por IP es la que dé cada plataforma. Los números de saturación medidos en local están en [carga](../carga.md).]

Fuentes: [`.env.example`](../../.env.example), [seguridad](../seguridad.md), [api](../api.md), [contenedor](../contenedor.md), [calidad](../calidad.md), [observabilidad](../observabilidad.md), [decisiones](../decisiones.md) (D13, D27, D28, D29, D30) y [requisitos](../requisitos.md) (E11, E13).
