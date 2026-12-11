# Seguridad

Los controles de seguridad que hoy existen en la API y en el sitio (E13, #32): qué ataque frena cada
uno, dónde está en el código o en la configuración y qué prueba lo fija. La lista incluye solo lo que
existe. Lo que no se pudo comprobar desde el repositorio va marcado `[PENDIENTE]`.

## Controles

| Control                                | Ataque que frena                                                                                                                                                                                     | Dónde está                                                                                                                                                                                                                             | Qué lo prueba                                                                                                                                                              |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Un solo origen en CORS                 | Una página de otro sitio que lee las respuestas de la API desde el navegador de una persona                                                                                                          | `apps/api/src/app.ts` (`@fastify/cors` y `CORS_ORIGIN`)                                                                                                                                                                                | `apps/api/src/cors.test.ts`                                                                                                                                                |
| Entradas validadas con JSON Schema     | Un cuerpo con campos de más, con tipos cambiados (la API no convierte `42` en `"42"`) o con valores fuera de las listas                                                                              | `postReportSchema` en `apps/api/src/reports.ts` y las opciones de `ajv` en `apps/api/src/app.ts`                                                                                                                                       | `apps/api/src/reports.test.ts`                                                                                                                                             |
| SQL con parámetros y en un solo módulo | Inyección de SQL por un campo del reporte                                                                                                                                                            | `apps/api/src/reports-repository.ts`. La regla `no-restricted-syntax` de `eslint.config.js` impide escribir SQL sobre `reports` en otro archivo                                                                                        | `pnpm lint` fija el módulo único. Ninguna prueba envía SQL hostil a propósito                                                                                              |
| Límite por IP y por dispositivo        | Ráfagas de reportes desde una red o desde un dispositivo, que moverían el nivel de un par                                                                                                            | `apps/api/src/rate-limit-hook.ts`, `apps/api/src/rate-limiter.ts` y los valores de `apps/api/src/config.ts`                                                                                                                            | `apps/api/src/rate-limit-hook.test.ts` y `apps/api/src/rate-limiter.test.ts`; `apps/api/src/start.test.ts` para `TRUST_PROXY_HOPS`                                         |
| CAPTCHA invisible de Turnstile         | Reportes enviados por programas, sin una persona                                                                                                                                                     | `apps/api/src/turnstile-hook.ts` y `apps/api/src/turnstile.ts`                                                                                                                                                                         | `apps/api/src/turnstile-hook.test.ts` y `apps/api/src/turnstile.test.ts`                                                                                                   |
| Token en `GET /metrics`                | Que cualquiera lea las métricas internas de la API                                                                                                                                                   | `registerMetrics` en `apps/api/src/metrics.ts` compara los SHA-256 con `timingSafeEqual`. En producción sin `METRICS_TOKEN` la ruta no existe (`apps/api/src/config.ts`)                                                               | `apps/api/src/metrics.test.ts` y `apps/api/src/config.test.ts`                                                                                                             |
| Cabeceras de seguridad de la API       | Que el navegador adivine otro tipo de contenido; que otra página muestre una respuesta en un marco; que un enlace filtre la dirección de origen; que alguien vuelva a HTTP tras una visita por HTTPS | `apps/api/src/security-headers.ts`, registrado en `apps/api/src/app.ts`                                                                                                                                                                | `apps/api/src/security-headers.test.ts`                                                                                                                                    |
| Cabeceras de seguridad del sitio       | Los mismos ataques, sobre las páginas del sitio                                                                                                                                                      | `apps/web/vercel.json`                                                                                                                                                                                                                 | `tooling/repo-contract/vercel-contract.test.js`                                                                                                                            |
| Errores 5xx sin detalle                | Que el cuerpo de un error revele el texto de una consulta SQL, una tabla o un código interno                                                                                                         | `apps/api/src/errors.ts`                                                                                                                                                                                                               | `apps/api/src/errors.test.ts`                                                                                                                                              |
| HTTPS en todo el tráfico               | Que alguien en la red lea o cambie lo que viaja entre la persona y el sitio o la API                                                                                                                 | Lo imponen las plataformas ([ver abajo](#https-lo-imponen-vercel-y-render)). En el repositorio, el destino del rewrite y las URL de `infra/terraform/variables.tf` son `https://`                                                      | `tooling/repo-contract/vercel-contract.test.js` fija el destino HTTPS del rewrite. Las plataformas no se probaron `[PENDIENTE]`                                            |
| Secretos solo en el entorno            | Credenciales en el repositorio o en su historial                                                                                                                                                     | `.gitignore` (solo `.env.example` se versiona), la regla de `eslint.config.js` que limita `process.env` a `apps/api/src/config.ts`, y el job `secrets` (gitleaks) de `.github/workflows/ci.yml`                                        | `apps/api/src/config.test.ts`; `tooling/repo-contract/ci-contract.test.js` fija el job `secrets`                                                                           |
| Puerta de dependencias                 | Una dependencia de producción con una vulnerabilidad alta o crítica conocida                                                                                                                         | `tooling/repo-contract/audit-gate.js`, `audit-allowlist.json` (hoy sin avisos aceptados) y el paso `pnpm audit:prod` de `.github/workflows/ci.yml`                                                                                     | `tooling/repo-contract/audit-gate.test.js`                                                                                                                                 |
| Dependabot mensual                     | Dependencias que se atrasan y acumulan avisos                                                                                                                                                        | `.github/dependabot.yml`                                                                                                                                                                                                               | `tooling/repo-contract/dependabot.test.js`                                                                                                                                 |
| Actions fijadas por SHA                | Un tag que se mueve y cambia el código que corre en el CI                                                                                                                                            | `.github/workflows/*.yml`                                                                                                                                                                                                              | `tooling/repo-contract/ci-contract.test.js`                                                                                                                                |
| Sentry sin datos personales            | Que los errores envíen a un servicio externo cabeceras, cookies, cuerpos o datos de la persona                                                                                                       | `apps/api/src/error-reporter.ts` y `apps/web/src/lib/sentry.ts`                                                                                                                                                                        | `apps/api/src/error-reporter.test.ts` y `apps/web/src/lib/sentry.test.ts`                                                                                                  |
| El reporte no guarda quién lo envía    | Que la base de datos acumule direcciones IP o identificadores de dispositivo                                                                                                                         | `insertReport` guarda `origin`, `destination` y `type` (`apps/api/src/reports-repository.ts`). La IP y el dispositivo solo forman la llave de un contador que vence con su ventana ([datos](datos.md#redis-los-contadores-de-límites)) | Ninguna prueba fija que `reports` no tenga columnas de IP o dispositivo. La migración `apps/api/migrations/1792595054448_create-banks-and-reports.sql` define las columnas |
| Imagen de la API sin root              | Que un fallo en la API corra con permisos de root dentro del contenedor                                                                                                                              | `apps/api/Dockerfile` (`USER node` y solo dependencias de producción)                                                                                                                                                                  | Ninguna prueba fija el usuario. El job `docker` de `.github/workflows/ci.yml` construye la imagen y comprueba que arranca                                                  |

## Cabeceras de seguridad

### La API

`apps/api/src/security-headers.ts` agrega estas cuatro cabeceras con un hook `onSend`. Van en todas las
respuestas: las que salen bien, las de error (400, 401, 404, 429), los 5xx, `GET /metrics` y el
preflight de CORS. El hook no reemplaza ninguna cabecera de CORS ni de caché
(`apps/api/src/security-headers.test.ts`).

| Cabecera                    | Valor              | Qué hace                                                                               |
| --------------------------- | ------------------ | -------------------------------------------------------------------------------------- |
| `X-Content-Type-Options`    | `nosniff`          | El navegador no adivina otro tipo para un JSON ni para el texto de `/metrics`          |
| `X-Frame-Options`           | `DENY`             | Ninguna página muestra una respuesta de la API dentro de un marco                      |
| `Referrer-Policy`           | `no-referrer`      | Un enlace que sale de una respuesta no manda la dirección de origen                    |
| `Strict-Transport-Security` | `max-age=31536000` | Tras una respuesta por HTTPS, el navegador usa solo HTTPS con este host durante un año |

La API no envía `Cross-Origin-Resource-Policy`: el sitio la llama desde otro origen. El valor de
`Strict-Transport-Security` no lleva `includeSubDomains` ni `preload`, porque el dominio de la API
(`onrender.com`) no es nuestro. La documentación de Render sobre TLS no dice que Render envíe esta
cabecera, así que la envía la API.

### El sitio

`apps/web/vercel.json` agrega estas cuatro cabeceras a todas las rutas del sitio, y su prueba
(`tooling/repo-contract/vercel-contract.test.js`) falla si desaparece una o si aparece otra sin
cambiar esa prueba. Otra prueba (`tooling/repo-contract/seguridad-doc.test.js`) falla si esta página no nombra
cada una de las cabeceras.

| Cabecera                 | Valor                                      | Qué hace                                                                                    |
| ------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `X-Content-Type-Options` | `nosniff`                                  | El navegador no adivina el tipo de un archivo del sitio                                     |
| `X-Frame-Options`        | `DENY`                                     | Ningún otro sitio muestra las páginas dentro de un marco                                    |
| `Referrer-Policy`        | `strict-origin-when-cross-origin`          | A otro sitio solo llega el origen, sin la ruta ni los parámetros (`?banco=`, `?de=`, `?a=`) |
| `Permissions-Policy`     | `camera=(), microphone=(), geolocation=()` | El sitio no usa cámara, micrófono ni ubicación, y ninguna página incrustada los recibe      |

- `strict-origin-when-cross-origin` es el valor que los navegadores ya usan sin cabecera. Se escribe
  para que no dependa del navegador. No se usa `no-referrer` porque no se probó con el widget de
  Turnstile.
- `vercel.json` no fija `Strict-Transport-Security`: Vercel lo envía solo, y una cabecera propia lo
  reemplazaría (ver [HTTPS](#https-lo-imponen-vercel-y-render)).
- **Prueba local del 2026-12-11.** Se hizo a mano, y no hay un script en el repositorio. Una build local
  de `apps/web` con la clave de sitio de prueba pública de Turnstile (`1x00000000000000000000AA`); un
  servidor estático local que agrega las cuatro cabeceras de `vercel.json`; y la API compilada, con la
  clave secreta de prueba pública de Cloudflare. Chromium llenó el formulario. El widget entregó su
  token en unos 2 s, `POST /reports` respondió `201` con las cabeceras de la API y la pantalla mostró
  «Gracias, recibimos tu reporte.». Sin las cabeceras del sitio, el `POST` también respondió `201`. No
  se ejercitó Sentry, porque la prueba no tenía DSN. Tampoco se probó Vercel: el servidor fue el local.
- **Comprobación sobre el despliegue del 2026-12-11.** Se comprobó con una solicitud HEAD a `GET /health`
  de la API y a `GET /` del sitio. La API respondió `x-content-type-options: nosniff`,
  `x-frame-options: DENY`, `referrer-policy: no-referrer` y `strict-transport-security: max-age=31536000`.
  El sitio respondió `x-content-type-options: nosniff`, `x-frame-options: DENY`,
  `referrer-policy: strict-origin-when-cross-origin`,
  `strict-transport-security: max-age=63072000; includeSubDomains; preload` y
  `permissions-policy: camera=(), microphone=(), geolocation=()`. Los valores de la API y los de las cuatro
  cabeceras de `vercel.json` coinciden con el código. `vercel.json` no fija `Strict-Transport-Security`.

## Content-Security-Policy: no incluida

Ni el sitio ni la API envían `Content-Security-Policy`. `[PENDIENTE]`

- **Qué se encontró.** El HTML que genera `apps/web` (`pnpm --filter web build`) trae un `<script>` en
  línea que arranca la aplicación, atributos `style=` (por ejemplo `<div style="display: contents">` de
  `apps/web/src/app.html`) y un favicon `data:`. Se verificó en `index.html` y `reportar.html` de la carpeta `build` de `apps/web`. Una política que bloquee lo que está en línea rompe la página. Con
  `'unsafe-inline'` en `script-src` casi no protege.
- **Qué necesitan los servicios externos.** Turnstile pide `script-src` y `frame-src` hacia
  `https://challenges.cloudflare.com` (fuente de Cloudflare, abajo). Según el issue #32, Sentry pide
  `connect-src` hacia `*.ingest.us.sentry.io`.
- **Cómo se podría hacer.** La opción `kit.csp` de SvelteKit calcula hashes para las páginas
  prerenderizadas y los entrega en una etiqueta `<meta http-equiv>`. En ese caso ignora
  `frame-ancestors`, `report-uri` y `sandbox` (fuente de SvelteKit, abajo).
- **Por qué no se incluyó.** Una política rota en producción detendría todos los reportes, y el
  proyecto no prueba contra producción. Se incluirá cuando se pruebe en una build local, con el
  formulario, Turnstile (clave de prueba pública) y el SDK de Sentry cargados, sin una sola violación.
- **Mientras tanto.** `X-Frame-Options: DENY` cubre el marco, y `nosniff` cubre el tipo de contenido.
  No cubren un script inyectado.

## HTTPS: lo imponen Vercel y Render

El código no impone HTTPS: lo hacen las plataformas. Esto es lo que dice su documentación. Nadie lo
probó desde este repositorio.

- **El sitio, en Vercel.** La documentación dice: «Every deployment on Vercel is served over an HTTPS
  connection». La CDN reenvía cada petición HTTP a HTTPS con un `308`. Vercel envía la cabecera de
  HSTS en `*.vercel.app` (`max-age=63072000; includeSubDomains; preload;`) y en un dominio propio
  (`max-age=63072000`). Fuente: https://vercel.com/docs/encryption
- **La API, en Render.** «Render automatically redirects all HTTP requests to HTTPS» y las aplicaciones
  y sitios estáticos reciben certificados TLS gratuitos y administrados. Fuente: https://render.com/docs/tls
  La página no menciona `Strict-Transport-Security`.
- **Lo que sí está en el repositorio.** El rewrite de `/api/status` apunta a una URL `https://`
  (`tooling/repo-contract/vercel-contract.test.js`). Las URL de la API y del sitio de
  `infra/terraform/variables.tf` son `https://`. La API envía `Strict-Transport-Security`.
- `[PENDIENTE]` Comprobar con `curl -sI` sobre `http://` de cada host que la redirección llega. La
  comprobación del 2026-12-11 no la miró. Hay que mirar también `GET /api/status` en el sitio: la API envía su propio
  `Strict-Transport-Security` (un año) y el rewrite podría dejarlo pasar en lugar del de Vercel (dos años).

## Errores sin detalle

`apps/api/src/errors.ts` es el único lugar que convierte un error en una respuesta HTTP.

- **Lo que pasaba.** Un error inesperado se dejaba a Fastify, que pone en el cuerpo del `500` el mensaje
  y el `code` del error original. Una prueba que lanza un error con el formato de PostgreSQL lo mostró: el cuerpo traía
  `relation "reports" does not exist` y `"code": "42P01"`.
- **Lo que pasa ahora.** Un error que termina en 5xx y que ninguna regla traduce responde
  `{ "statusCode": 500, "error": "Internal Server Error", "message": "Unexpected error. Try again later." }`.
  Un error con su propio 5xx (por ejemplo, `502`) usa el nombre estándar de ese código y el mismo
  mensaje. El detalle queda en el log del servidor y en Sentry (`apps/api/src/errors.test.ts`).
- **Lo que no cambia.** Los 4xx de Fastify conservan su mensaje, que solo repite lo que la persona
  envió (por ejemplo, `body/type must be equal to one of the allowed values`). El `404` nombra el método
  y la ruta que se pidió. Los `503` explícitos (base de datos sin respuesta, estado sin calcular)
  siguen con su texto, que no trae ningún dato interno.

## Lo que no cubre

- **CORS no frena a un script ni a `curl`.** Lo aplica el navegador. Contra el abuso están los límites
  y Turnstile ([api](api.md#cors)).
- **Turnstile en producción.** Sin `TURNSTILE_SECRET_KEY` la API no verifica nada. `docs/requisitos.md`
  (E13) dice que falta activarlo en producción con las claves. `[PENDIENTE]`
- **Los límites se pueden rodear con muchas IP.** El límite por dispositivo depende de un identificador
  que la persona puede borrar o inventar ([api](api.md#identificador-del-dispositivo)). Un ataque
  repartido en muchas direcciones solo lo frena Turnstile, y Turnstile no está confirmado en producción.
- **Sin Content-Security-Policy.** Ver la sección anterior. `[PENDIENTE]`
- **El mensaje fijo de los 5xx no se comprobó en el despliegue.** Solo está en el código y en sus pruebas.
  `[PENDIENTE]`
- **`PUBLIC_API_URL` no se valida.** `apiBaseUrl` (`apps/web/src/lib/status.ts`) acepta cualquier URL: nada
  en el código del sitio exige que sea `https://`.
- **`GET /health` publica el commit desplegado.** El CI lo necesita para distinguir el despliegue nuevo
  ([api](api.md#get-health)). No es un secreto, pero dice qué versión corre.
- **El tamaño del cuerpo es el de Fastify.** La API no lo configura: se mide `bodyLimit` de 1 MiB
  (1048576 bytes) en `fastify@5.12.5`.
- **No se sabe si las conexiones a PostgreSQL y a Redis usan TLS.** Depende de `DATABASE_URL` y de
  `REDIS_URL` en cada plataforma, y esos valores no están en el repositorio. `[PENDIENTE]`
- **No hay análisis estático de seguridad ni pruebas de penetración.** Ningún workflow ejecuta CodeQL ni
  una herramienta parecida.
- **Denegación de servicio.** Más allá de los límites por IP, la protección es la que dé la plataforma.
  `[PENDIENTE]` Los números de saturación medidos están en [carga](carga.md).

## Fuentes

Consultadas el 2026-12-11.

- Vercel, cifrado y TLS: https://vercel.com/docs/encryption
- Render, TLS: https://render.com/docs/tls
- Cloudflare Turnstile, Content Security Policy: https://developers.cloudflare.com/turnstile/reference/content-security-policy/
- SvelteKit, configuración (`kit.csp`): https://svelte.dev/docs/kit/configuration
