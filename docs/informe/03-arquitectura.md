# 3. Arquitectura

El sistema es un monolito con un worker. La API y el worker corren en el mismo proceso, dentro de un solo contenedor Docker en Render (D1, [decisiones](../decisiones.md)). El frontend es estático y vive en Vercel. La fuente de verdad es PostgreSQL en Supabase. No hay Kubernetes ni microservicios. Esta sección resume [arquitectura](../arquitectura.md), que trae el detalle y la justificación.

## Diagrama

![Arquitectura en producción](img/arquitectura.png)

Figura 1. La arquitectura en producción, recortada de la diapositiva 3 de la presentación del segundo corte. La figura no dibuja Redis, que es opcional y no se usa en producción (#178), ni Prometheus, que lee `GET /metrics` y corre en local o en Grafana Cloud. El diagrama completo está en [arquitectura](../arquitectura.md#diagrama), y la tabla de comunicaciones de abajo lista cada conexión.

## Componentes y responsabilidades

| Componente                            | Responsabilidad                                                                                                               | Estado hoy                                                                                                                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend (SvelteKit estático, Vercel) | Muestra el estado por banco y la matriz de pares, y envía el formulario de reporte. No tiene servidor propio (D3).            | Estado, reporte y vista por banco (#7, #16, #159). Falta el historial de 24 horas (#25, #29).                                                                                        |
| API (Fastify)                         | Recibe los reportes, los valida, aplica los límites y sirve el estado desde la copia en memoria.                              | `/reports` con sus límites y `/status` (#5, #21, #30).                                                                                                                               |
| Worker                                | Recalcula el nivel de cada par de bancos desde PostgreSQL cada 30 s y lo deja en memoria. Corre dentro del proceso de la API. | Activo (#6, #21). El intervalo es `STATUS_INTERVAL_MS` ([`config.ts`](../../apps/api/src/config.ts)).                                                                                |
| PostgreSQL (Supabase)                 | Fuente de verdad: bancos, reportes y totales por hora. Solo la API y el worker se conectan.                                   | En producción (#8).                                                                                                                                                                  |
| Redis (Upstash)                       | Contadores de los límites de reportes, solo si la API tiene `REDIS_URL`.                                                      | Opcional y sin uso en producción: `REDIS_URL` no está definida en Render (#178). El código sigue en `main`; la decisión de quitarlo no está hecha.                                   |
| CDN de Vercel                         | Guarda `GET /status` 10 s, y 10 s más mientras lo renueva (D26).                                                              | El 2026-12-09 y el 2026-12-10, dos peticiones seguidas a `/api/status` dieron `x-vercel-cache: MISS` y luego `HIT` ([arquitectura](../arquitectura.md#infraestructura-como-código)). |
| Cloudflare Turnstile                  | CAPTCHA invisible contra bots. La API verifica el token antes de los límites (D29).                                           | Hecho en el código (#27). Nadie lo probó de punta a punta en producción ([seguridad](../seguridad.md#lo-que-no-cubre)).                                                              |
| Sentry                                | Guarda los errores 5xx de la API y los del navegador.                                                                         | Hecho en el código (#42). Solo envía si `SENTRY_DSN` o `PUBLIC_SENTRY_DSN` están definidas.                                                                                          |
| Better Stack                          | Llama a `GET /health` cada 3 min, avisa por correo y mantiene despierto el servicio de Render (D5).                           | Activo (#43).                                                                                                                                                                        |
| Prometheus y Grafana                  | Leen `GET /metrics` de la API y dibujan el tablero (#44, D30).                                                                | Corren en local con `docker compose` o en Grafana Cloud, no en Render ([observabilidad](../observabilidad.md)).                                                                      |
| GitHub Actions                        | CI en cada PR. Al fusionar en `main`, el job `deploy` llama al Deploy Hook de Render y prueba `/health` (D23).                | CI y CD activos (#41). Ver la sección 9.                                                                                                                                             |

## Comunicaciones

| Origen          | Destino               | Cómo                                                    | Qué viaja                                                                                                                                 |
| --------------- | --------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Navegador       | Vercel                | HTTPS                                                   | Los archivos estáticos del frontend.                                                                                                      |
| Navegador       | Vercel, `/api/status` | HTTPS, mismo origen                                     | La petición del estado: al abrir la página y cada 30 s con la pestaña visible.                                                            |
| Vercel          | API, `GET /status`    | `rewrite` ([`vercel.json`](../../apps/web/vercel.json)) | La CDN responde si tiene una copia de menos de 10 s. Si no, pide el estado a la API, que responde desde memoria sin consultar PostgreSQL. |
| Navegador       | API, `POST /reports`  | HTTPS, JSON, directo                                    | El reporte. No pasa por el `rewrite`: así la API ve la IP de la persona y los límites por IP siguen sirviendo (D26).                      |
| API y worker    | PostgreSQL            | Protocolo PostgreSQL, TLS                               | La API escribe los reportes. El worker los lee para calcular el estado.                                                                   |
| API             | Redis                 | Protocolo Redis, TLS, solo con `REDIS_URL`              | Los contadores de los límites. Sin la variable, la API los cuenta en su memoria.                                                          |
| Navegador y API | Turnstile             | HTTPS                                                   | El navegador carga el widget y manda el token. La API lo verifica con `TURNSTILE_SECRET_KEY`.                                             |
| API y navegador | Sentry                | HTTPS                                                   | Los errores 5xx de la API y los errores sin capturar del navegador.                                                                       |
| Better Stack    | API, `GET /health`    | HTTPS, cada 3 min                                       | La comprobación de que la API responde.                                                                                                   |
| Prometheus      | API, `GET /metrics`   | HTTPS, token bearer si `METRICS_TOKEN` existe           | Contadores y medidores agregados. Ninguna serie lleva un reporte, un dispositivo ni una IP.                                               |
| GitHub Actions  | Render                | Deploy Hook                                             | El despliegue del commit fusionado.                                                                                                       |

Fuentes: tabla de [componentes](../arquitectura.md#componentes) y diagrama de [arquitectura](../arquitectura.md#diagrama), contrastadas con [`vercel.json`](../../apps/web/vercel.json) y [`config.ts`](../../apps/api/src/config.ts).

## Los tres flujos

- **Enviar un reporte.** La API valida el cuerpo contra el esquema. Si tiene `TURNSTILE_SECRET_KEY`, verifica el token y responde 403 si falta o lo rechaza. Revisa el límite por IP y por dispositivo y par, con 429 y `Retry-After`. Después guarda el reporte en PostgreSQL.
- **Calcular el estado.** Cada 30 s, el worker lee los reportes de PostgreSQL, recalcula el nivel de cada par y lo deja en memoria.
- **Ver el estado.** El navegador pide `/api/status`. La CDN responde con su copia o pide `GET /status` a la API. La pantalla muestra niveles calculados desde los reportes de las personas. El sistema no comprueba si un banco funciona.

## Dónde vive el estado

PostgreSQL es la fuente de verdad: si se pierde, se pierde la historia. El estado de cada par vive en la memoria del proceso y es derivado: el worker lo recalcula desde PostgreSQL en su primera pasada, así que un reinicio no pierde datos y solo deja `GET /status` en 503 hasta que esa pasada termina. El detalle por componente está en la sección 12.

## Si algo falla

Ante una falla de la base, la escritura prioriza la consistencia y la lectura, la disponibilidad: `POST /reports` responde 503 y no finge que guardó, y `GET /status` sirve el último estado calculado. Las filas por componente (PostgreSQL, reinicio de Render, Redis, Turnstile, Sentry, Prometheus, Better Stack y GitHub Actions) están en [arquitectura](../arquitectura.md#si-algo-falla). Las cabeceras de seguridad de la API y del sitio (#32) están en [seguridad](../seguridad.md#cabeceras-de-seguridad).
