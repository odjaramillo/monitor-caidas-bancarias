# Arquitectura

Un monolito con un worker: la API y el worker corren en el mismo proceso, dentro de un solo
contenedor (D1). No hay Kubernetes ni microservicios. Este documento muestra cada componente, cómo
se comunica con los demás y qué modelo de servicio usa. La justificación de cada elección está en
la [propuesta](propuesta.md) y en las [decisiones](decisiones.md). Los reportes no pasan por un
stream de Redis (D21).

## Diagrama

![Arquitectura del sistema en capas: el navegador, el frontend y la CDN de Vercel, la API y el worker en Render, PostgreSQL en Supabase, Redis opcional y los servicios externos.](diagramas/arquitectura.svg)

Figura 1. Las líneas continuas son el tráfico de la aplicación. Las punteadas son lo opcional, lo
externo y la operación: los servicios externos, el despliegue y las conexiones a Redis, a Sentry y a
Turnstile, que existen solo con `REDIS_URL`, con `SENTRY_DSN` o `PUBLIC_SENTRY_DSN`, y con
`TURNSTILE_SECRET_KEY` o `PUBLIC_TURNSTILE_SITE_KEY`. El dibujo no traza la línea del navegador a Sentry
(`PUBLIC_SENTRY_DSN`). Prometheus lee `GET /metrics` de la API (#44, D30): corre en local o en Grafana
Cloud, no en Render. Con `REDIS_URL`, la API cuenta los límites de reportes en Redis (#30). El estado
vive en la memoria del proceso, y la CDN de Vercel guarda `GET /status` 10 s (D26). En producción, el
equipo define la variable en Render (#64 crea Upstash con Terraform). La API y el worker leen y
escriben el estado por el puerto `StatusStore` (#113). Supabase, Upstash y el servicio de Render están
en la misma región, Oregon (`us-west-2`), para que cada consulta de la API a sus datos no cruce el
país. La fuente del diagrama es [`arquitectura.d2`](diagramas/arquitectura.d2).

El navegador descarga el frontend desde la CDN de Vercel. El frontend no tiene servidor propio: son
archivos estáticos (D3). Después llama a la API de dos maneras. El estado lo pide a `/api/status`,
en el mismo origen: Vercel lo reescribe hacia `GET /status` de la API y guarda la respuesta 10 s
(D26). `POST /reports` va directo a la API, sin pasar por ese rewrite.

## Flujo de un reporte

![Recorrido de un reporte: el formulario con el token de Turnstile, la API que valida y guarda, el worker que calcula el estado cada 30 s y la pantalla que lo pide a través de la CDN.](diagramas/flujo-de-un-reporte.svg)

Figura 2. La API valida el cuerpo (`400`), verifica el token (`403`), aplica los límites (`429`) y
después guarda el reporte. El worker corre aparte, cada 30 s: cuenta los reportes de los últimos 15
minutos de cada par, calcula su nivel y deja el estado en memoria. `GET /status` lo lee de esa copia.
La CDN de Vercel guarda la respuesta 10 s y la sirve vieja otros 10 s mientras pide la nueva
(`stale-while-revalidate`). La pantalla pide el estado cada 30 s. Por eso el estado que se ve puede
tener hasta unos 50 s ([Datos](datos.md#la-caché-del-estado-la-cdn-de-vercel)). La fuente del diagrama
es [`flujo-de-un-reporte.d2`](diagramas/flujo-de-un-reporte.d2).

## Componentes

| Componente            | Qué hace                                                                                                                   | Con quién se comunica y cómo                                                                                                                                                                                                                                                                                                                      | Hoy                                                                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend              | Muestra «Tu banco» con su entrada y su salida, los pares con reportes, la matriz de 10 × 10 y el formulario de reporte     | El navegador lo descarga de Vercel por HTTPS. Pide el estado a `/api/status` al abrir la página y cada 30 s mientras la pestaña está visible, y guarda el banco elegido en `?banco=`. `POST /reports` va directo a la API, con JSON, sin pasar por el rewrite de Vercel                                                                           | Estado, reporte y vista por banco de 15 minutos (#7, #16, #159). Falta el historial de 24 horas (#25, #29)                                  |
| API                   | Recibe reportes, los valida, frena el abuso y sirve el estado                                                              | Recibe HTTPS del navegador y `GET /status` desde la CDN de Vercel. Escribe los reportes en PostgreSQL y responde el estado desde la copia en memoria, con `Cache-Control` para la CDN (D26). Aplica los límites por dispositivo e IP con contadores en Redis, o en memoria sin `REDIS_URL` (#30). En el Corte 2 verifica el CAPTCHA con Turnstile | `/reports` con sus límites y `/status` (#5, #21, #30)                                                                                       |
| Worker                | Recalcula el nivel de cada par de bancos desde PostgreSQL y lo deja en memoria                                             | Corre dentro del proceso de la API. Lee PostgreSQL                                                                                                                                                                                                                                                                                                | Estado en memoria cada 30 s (#6, #21)                                                                                                       |
| PostgreSQL (Supabase) | Fuente de verdad: bancos, reportes y totales por hora                                                                      | Solo la API y el worker se conectan, con una URL de conexión que vive en las variables de Render                                                                                                                                                                                                                                                  | Migrada y en producción (#8)                                                                                                                |
| Redis (Upstash)       | Estado temporal: contadores de los límites de reportes, con la vida de su ventana (#30). La caché del estado salió con D26 | Solo la API se conecta, con TLS. Todo lo que guarda se puede reconstruir desde PostgreSQL                                                                                                                                                                                                                                                         | Contadores de límites (#30) hechos: la API los usa en Redis solo con `REDIS_URL`. Sin ella, cada instancia cuenta los límites en su memoria |
| Cloudflare Turnstile  | CAPTCHA invisible contra bots                                                                                              | El navegador carga el widget desde `challenges.cloudflare.com` con `PUBLIC_TURNSTILE_SITE_KEY` y manda el token en el reporte; la API lo verifica contra Cloudflare con `TURNSTILE_SECRET_KEY` antes de los límites. Si se agregan cabeceras CSP, deben permitir ese dominio en `script-src`, `frame-src` y `connect-src`                         | Hecho en el código (#27, D29). Falta crear el widget y poner las dos claves                                                                 |
| Sentry                | Guarda los errores de la API y del navegador con su ruta y su traza                                                        | La API le envía por HTTPS cada error que termina en 5xx, y el navegador sus errores sin capturar. Solo si `SENTRY_DSN` o `PUBLIC_SENTRY_DSN` están definidas                                                                                                                                                                                      | Hecho en el código (#42). Falta el DSN real y ver un error provocado                                                                        |
| Better Stack          | Monitorea que la API responda y la mantiene despierta (D5)                                                                 | Llama a `GET /health` cada 3 min, el mínimo del plan gratis. Avisa por correo al equipo y publica la página de estado https://monitor-caidas-bancarias.betteruptime.com                                                                                                                                                                           | Activo (#43)                                                                                                                                |
| Prometheus y Grafana  | Muestra las métricas de la API: reportes, latencia, errores, caché, worker y pool                                          | Prometheus lee `GET /metrics` de la API cada 5 s, con token bearer si `METRICS_TOKEN` existe. Grafana dibuja el tablero. Corre en local con `docker compose` o en Grafana Cloud                                                                                                                                                                   | Hecho en el código y en local (#44). Falta `METRICS_TOKEN` en Render                                                                        |
| GitHub Actions        | CI en cada PR: lint, tipos, pruebas, build y arranque de la imagen, secretos y auditoría. CD al fusionar en `main`         | Lee el repositorio. El job `deploy` llama al Deploy Hook de Render y prueba `/health` (D23)                                                                                                                                                                                                                                                       | CI y CD activos (#41)                                                                                                                       |

## Infraestructura como código

Terraform define el proyecto de Vercel y el servicio de Render en [`infra/terraform`](../infra/terraform/README.md)
(#63). Hay un módulo por plataforma, así que #64 agrega Supabase y Upstash al lado. El código
describe lo que ya existe: la configuración del servicio (Docker, plan gratuito, Oregon, `/health`,
Auto-Deploy apagado) y los nombres de las variables. Los secretos son variables sin valor.
El estado de Terraform guarda esos secretos, así que no se versiona: vive en un archivo local de
quien aplica (D28). El CI revisa el formato y la validez de los archivos, y compara el código con
la plataforma real cuando están los secretos del repositorio. Nunca aplica.

El _Root Directory_ del proyecto de Vercel es `apps/web`: lo declara `root_directory` en
[`modules/vercel/main.tf`](../infra/terraform/modules/vercel/main.tf). Vercel solo lee `vercel.json` desde esa
carpeta, así que el rewrite de `/api/status` (D26) vive en `apps/web/vercel.json`. En producción el rewrite
responde: el 2026-12-09 y el 2026-12-10 dos peticiones seguidas a `/api/status` dieron `x-vercel-cache: MISS` y
luego `HIT`. [PENDIENTE: la variable `PUBLIC_STATUS_URL` en Preview y la prueba del rewrite en una vista previa
las hace una persona en Vercel (#157).]

## Dónde vive el estado

PostgreSQL es la fuente de verdad: si se pierde, se pierde la historia. El estado de cada par de
bancos vive en la memoria del proceso, y la CDN de Vercel guarda la respuesta 10 s (D26). Es un estado derivado: el worker lo recalcula desde
PostgreSQL en su primera pasada, apenas arranca el proceso. Por eso un reinicio no pierde datos.
Solo deja `GET /status` en 503 hasta que termina esa pasada.

Cada instancia de la API tendría su propia copia y su propio worker. Las copias coinciden, porque
todas calculan desde PostgreSQL con la misma regla, y como mucho difieren en una pasada (30 s). Lo
que limita las instancias es la base: cada worker suma 3 consultas por pasada, y dos pools con el
valor por defecto de `DB_POOL_MAX`, 10, pasan las 15 conexiones de Supabase (sección 8 de la
[propuesta](propuesta.md)). Con `REDIS_URL`, las instancias comparten los contadores de los límites
(#30). Sin ella, cada instancia contaría los suyos. El análisis completo está en #36.

## Errores y logs

**Logs.** El logger de Fastify escribe una línea JSON por evento, con nivel, método, ruta y, al
terminar cada solicitud, el código de respuesta y su duración (`responseTime`). `LOG_LEVEL` fija el
nivel. Render los muestra en los logs del servicio.

**Errores.** Sentry tiene un proyecto por componente. El proyecto `api` (Node.js) recibe los errores de
la API con `SENTRY_DSN`, que se define en Render. El proyecto `web` (Svelte, navegador) recibe los del
frontend con `PUBLIC_SENTRY_DSN`, que se define en Vercel, en Production y Preview.

- **Qué se envía.** De la API, cada error que llega al manejador central de errores y termina en 5xx:
  el error no previsto (500) y el 503 de una base de datos que no responde. `GET /health` y
  `GET /status` responden 503 por sí mismas, sin pasar por ese manejador, así que ese 503 no se envía.
  El manejador es el único que envía un error de una ruta: la integración de Fastify del SDK está
  apagada, porque enviaba el error antes y sin etiquetas. Cada evento lleva su traza, la ruta (el
  patrón, como `/reports`, no la URL con sus parámetros), el método, el código de respuesta y el commit
  desplegado como `release`. Del navegador, los errores y las promesas rechazadas que nadie captura,
  con `PUBLIC_SENTRY_RELEASE` como `release` si se definió al construir. Los fallos del proceso de
  la API (`uncaughtException` y `unhandledRejection`) también los captura el SDK. Después de
  enviarlos, la API termina con código 1, igual que Node sin Sentry: una promesa rechazada sin
  capturar no deja el proceso vivo (modo `strict`).
- **Qué no se envía.** Las respuestas 4xx, porque son entradas inválidas y no fallas. Tampoco el cuerpo de
  la solicitud, las cabeceras, las cookies, la IP ni el query string (`dataCollection` apaga cada
  categoría de datos personales), ni trazas de rendimiento (`tracesSampleRate` no se define: el valor
  0 encendería las integraciones de trazas). El navegador tampoco envía sesiones: la integración
  `BrowserSession` está quitada.
- **Sin la variable no hay envío.** Si `SENTRY_DSN` falta o está vacía, la API usa un reportero que no
  hace nada. Si `PUBLIC_SENTRY_DSN` no estaba al construir el frontend, el navegador no inicializa
  Sentry. Un fallo de Sentry no cambia la respuesta de la API ni la retrasa.
- **Al cerrar.** La API espera hasta 2 s a que Sentry envíe lo pendiente antes de terminar el proceso.

**Provocar un error a propósito.** Hace falta el DSN real, así que solo lo puede hacer una persona del
equipo.

- API: `pnpm --filter api sentry:check` con `SENTRY_DSN` y `DATABASE_URL` definidas en el entorno o
  en `.env`. Lee la misma configuración que la API, así que también necesita `DATABASE_URL`, aunque
  no se conecta a la base de datos. Envía un error con la ruta `/sentry-check` y espera a que salga.
  Sin `SENTRY_DSN` o sin `DATABASE_URL`, termina con código 1 y lo dice.
- Web: en la consola del navegador, sobre el sitio desplegado con `PUBLIC_SENTRY_DSN` ya incluida en el
  build, ejecuta `setTimeout(() => { throw new Error('Sentry check') })`.

El error aparece en el proyecto `api` o `web` de Sentry con su traza.

## Métricas y panel

La API cuenta lo que puede observar de sí misma y lo publica en `GET /metrics`, en el formato de texto de
Prometheus (D30). Un gancho por respuesta cuenta cada petición por método, ruta (el patrón, no la URL),
estado y tiempo. `GET /status` cuenta si la copia en memoria respondió. El worker cuenta cada pasada,
y la edad del último estado sale de su `updatedAt`. El pool de PostgreSQL aporta sus conexiones totales,
libres y en espera. Son números agregados: ninguna serie lleva un reporte, un dispositivo ni una IP.

Sin `METRICS_TOKEN`, la ruta está abierta fuera de producción y en producción no existe. Con el token, exige
`Authorization: Bearer`. El tablero, las consultas, lo que la API no ve (por ejemplo, los aciertos de la CDN
de Vercel) y cómo abrirlo están en [Observabilidad](observabilidad.md).

## Los tres flujos

**Enviar un reporte.** El navegador envía `POST /reports` directo a la API, no por el rewrite de
`/api/status`: así la API ve la IP de la persona y los límites por IP (#30) siguen sirviendo (D26).
La API valida el cuerpo contra el esquema
y guarda el reporte en PostgreSQL. Antes de guardar, revisa el límite por IP y el límite por dispositivo y par (#30): con `REDIS_URL` los
cuenta en Redis, y si alguno se pasó responde 429 con `Retry-After`. Si Redis no responde, los cuenta en
memoria con un límite por IP más bajo (#38, D27). Si el reporte no se guarda, devuelve
su unidad al contador. Antes de los límites, si la API tiene `TURNSTILE_SECRET_KEY`, verifica el token del CAPTCHA contra Cloudflare y responde 403 si falta o lo rechaza (#27, D29). Un stream de Redis delante de
PostgreSQL queda como siguiente paso del análisis de escalabilidad (D21, #36).

**Calcular el estado.** Cada 30 s, el worker lee los reportes de PostgreSQL y recalcula el nivel de
cada par de bancos. Deja el resultado en memoria.

**Ver el estado.** El navegador pide `/api/status` a Vercel al abrir la página y otra vez cada 30 s
mientras la pestaña está visible. Una pestaña oculta no pide nada, y al volver pide de inmediato. Si
la CDN tiene una copia de menos de 10 s, responde sin llamar a la API. Si no, Vercel pide
`GET /status` a la API, que responde desde la copia en memoria. En ningún caso consulta PostgreSQL
(D26).

Un estado que ya está en pantalla se queda mientras la página pide el siguiente. Si el siguiente
falla, el estado envejece, y a los 3 minutos la pantalla avisa que puede estar desactualizado (#26).
El banco que mira la persona vive en la dirección, como `?banco=<id>`: un enlace abre el mismo banco
en cualquier teléfono, y sin `?banco=` la pantalla abre en el último banco que se eligió en ese
dispositivo. Eso pasa en el navegador: la API no recibe el banco.

## Si algo falla

Así responde el sistema hoy. La sección 7 de la [propuesta](propuesta.md) describe el plan con el
stream de Redis, que salió con D21.

| Falla                                        | Qué pasa hoy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL no responde                       | `POST /reports` responde 503 y el reporte no se guarda: el formulario pide intentar de nuevo. El worker registra el error y conserva el último estado, así que `GET /status` sigue respondiendo. `GET /health` responde 503                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| El contenedor se reinicia o Render lo duerme | Se pierde el estado en memoria. `GET /status` responde 503 hasta que termina la primera pasada del worker; la CDN no guarda ese 503. Los reportes no se pierden: están en PostgreSQL                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Redis no responde                            | `GET /status` no usa Redis, así que no cambia: el worker recalcula el estado cada 30 s en memoria (D26). El cliente de Redis se reconecta solo. `POST /reports` sigue aceptando reportes: cada instancia cuenta los límites en su memoria, con un máximo por IP de `RATE_LIMIT_FALLBACK_IP_MAX` (10 por defecto), y registra cada fallo (#38, D27). El modo degradado de PostgreSQL todavía no existe                                                                                                                                                                                                                                                       |
| La API no responde o Render la durmió        | El navegador espera hasta 8 s. Si la pantalla de estado no tenía un estado, muestra «No pudimos cargar el estado. Intenta de nuevo.»; si ya lo tenía, lo deja en pantalla y a los 3 minutos avisa que puede estar desactualizado (#26). El formulario muestra «No pudimos enviar tu reporte. Intenta de nuevo.». Los reportes enviados antes están en PostgreSQL. Al despertar, la API recupera el estado como en la fila del reinicio. Better Stack (#43) existe para que Render no la duerma (D5)                                                                                                                                                         |
| Vercel no entrega el frontend                | El navegador no carga la aplicación y no hay nada que mostrar. La API y los datos siguen intactos, y quien ya tenía la página abierta puede seguir enviando reportes porque llama a la API directamente                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Cloudflare Turnstile no responde             | Con `TURNSTILE_SECRET_KEY`, la API espera 3 s a Cloudflare. Si no responde (tiempo agotado, red, 5xx o un error del servicio o de la clave), el reporte pasa con el límite por IP de `RATE_LIMIT_FALLBACK_IP_MAX` (10 por defecto) y la API registra el error (`turnstile verification failed, using the lower limit`), sin el token ni la clave (#27, D29). Un token que Cloudflare rechaza o que falta recibe 403. Si el navegador no carga el script de Cloudflare (un bloqueador, o Cloudflare caído), el formulario no manda el reporte y pide recargar la página: la API no acepta reportes sin token. Sin `TURNSTILE_SECRET_KEY` no se verifica nada |
| Sentry no responde                           | La API y el navegador siguen igual: el reporte de un error nunca cambia la respuesta ni la retrasa. Los errores que no alcanzaron a salir se pierden, y al cerrar, la API espera hasta 2 s a que salgan los pendientes. No hay cola persistente                                                                                                                                                                                                                                                                                                                                                                                                             |
| Prometheus o Grafana no responden            | Nada cambia en la API: `GET /metrics` solo lee la memoria del proceso y el pool, y no consulta PostgreSQL. El panel queda sin datos hasta que vuelvan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Better Stack no responde                     | Su caída no cambia la API: pierde el aviso de caídas y la llamada que mantiene despierto el servicio de Render (D5), así que Render puede dormirlo y vale la fila del reinicio                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| GitHub Actions falla                         | No hay despliegue: la API de producción sigue con la versión anterior. El job `deploy` también falla si `/health` no responde 200 con el commit esperado (D23), y `main` no acepta un PR con `checks`, `docker`, `secrets` o `issue` en rojo                                                                                                                                                                                                                                                                                                                                                                                                                |

Ante una falla de la base, la escritura prioriza la consistencia y la lectura, la disponibilidad:
`POST /reports` no finge que guardó, y `GET /status` sirve el último estado calculado.

`GET /health` consulta la base. Si PostgreSQL falla, un monitor marca toda la API como caída,
aunque `GET /status` siga respondiendo.

## Modelos de servicio

Ninguna pieza usa IaaS (infraestructura como servicio): nadie del equipo administra un servidor, un
sistema operativo ni una red. Cada plataforma se encarga de eso, y el equipo solo entrega código,
una imagen o datos.

| Pieza               | Plataforma            | Modelo | Qué administra la plataforma                        | Qué administra el equipo                                                                                        | Por qué este modelo                                                                         |
| ------------------- | --------------------- | ------ | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Frontend            | Vercel Hobby          | PaaS   | Build, CDN, HTTPS y dominio                         | El código de SvelteKit                                                                                          | Archivos estáticos servidos desde la CDN aguantan un pico de lecturas sin ejecutar código   |
| API y worker        | Render (Docker)       | PaaS   | Servidor, red, HTTPS, reinicios y logs              | El Dockerfile, el código y las variables                                                                        | Corre nuestra imagen sin administrar una máquina; el plan gratuito cubre un servicio        |
| Base de datos       | Supabase PostgreSQL   | DBaaS  | Instalación, parches y disponibilidad de PostgreSQL | El esquema, las consultas, los datos y sus respaldos: el plan gratuito no los incluye ([respaldo](respaldo.md)) | Una base relacional administrada y gratuita para la fuente de verdad                        |
| Caché y límites     | Upstash Redis         | DBaaS  | Servidor de Redis, persistencia y TLS               | Qué llaves se guardan y su tiempo de vida                                                                       | Cobra por comando, así que sin tráfico no consume; no hay un servidor de Redis que mantener |
| CAPTCHA             | Cloudflare Turnstile  | SaaS   | Todo el servicio                                    | La clave del sitio y la verificación                                                                            | Construir un CAPTCHA propio no tiene sentido para el problema                               |
| Errores y monitoreo | Sentry y Better Stack | SaaS   | Todo el servicio                                    | Qué se envía y qué alerta                                                                                       | Usar el producto listo cuesta $0 en sus planes gratuitos                                    |
| CI/CD               | GitHub Actions        | SaaS   | Las máquinas que corren cada job                    | Los workflows en `.github/workflows/`                                                                           | Gratis en un repositorio público, junto al código (D6)                                      |

PaaS: plataforma como servicio. DBaaS: base de datos como servicio. SaaS: software como servicio.
Los límites de cada plan gratuito están en la sección 8 de la [propuesta](propuesta.md).
