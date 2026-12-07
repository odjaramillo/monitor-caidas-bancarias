# Arquitectura

Un monolito con un worker: la API y el worker corren en el mismo proceso, dentro de un solo
contenedor (D1). No hay Kubernetes ni microservicios. Este documento muestra cada componente, cómo
se comunica con los demás y qué modelo de servicio usa. La justificación de cada elección está en
la [propuesta](propuesta.md) y en las [decisiones](decisiones.md). Los reportes no pasan por un
stream de Redis (D21).

## Diagrama

```mermaid
flowchart LR
  subgraph R1[Render · un contenedor Docker]
    A[API<br/>Fastify]
    W[Worker<br/>intervalo en el mismo proceso<br/>estado en memoria]
  end
  U[Usuario<br/>navegador] -->|HTTPS| F[Frontend<br/>SvelteKit estático<br/>Vercel · CDN]
  U -->|HTTPS · JSON| A
  U -.->|con PUBLIC_SENTRY_DSN · errores del navegador| S
  U -.->|token del CAPTCHA| T[Cloudflare Turnstile]
  A -.->|con REDIS_URL · protocolo Redis · TLS| R[(Upstash Redis<br/>caché · límites)]
  A -->|protocolo PostgreSQL · TLS| P[(Supabase PostgreSQL<br/>fuente de verdad)]
  W -.->|con REDIS_URL · protocolo Redis · TLS| R
  W -->|protocolo PostgreSQL · TLS| P
  A -.->|verifica el token| T
  A -.->|con SENTRY_DSN · errores 5xx| S[Sentry]
  B[Better Stack] -.->|GET /health cada 30 s| A
  G[GitHub Actions<br/>CI/CD] -.->|despliegue| R1
```

Figura 1. Las líneas continuas son el tráfico de la aplicación hoy. Las punteadas son servicios
externos, el despliegue, lo que llega en el Corte 2, y las conexiones a Redis y a Sentry, que existen
solo con `REDIS_URL` y con `SENTRY_DSN` o `PUBLIC_SENTRY_DSN`. Con `REDIS_URL`, la API y el worker usan Redis para el estado (#37). Sin ella, el
estado vive en la memoria del proceso. En producción, el equipo define la variable en Render (#64
crea Upstash con Terraform). La API y el worker leen y escriben el estado por el puerto
`StatusStore` (#113), así que la caché cambió una implementación y no las rutas. Supabase, Upstash y el servicio de Render están en la
misma región, Oregon (`us-west-2`), para que cada consulta de la API a sus datos no cruce el país.

El navegador descarga el frontend desde la CDN de Vercel y después llama a la API directamente. El
frontend no tiene servidor propio: son archivos estáticos (D3).

## Componentes

| Componente            | Qué hace                                                                                                                                | Con quién se comunica y cómo                                                                                                                                                                                                                                                                                                  | Hoy                                                                                                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend              | Muestra el estado de cada par de bancos, el formulario de reporte y el detalle por banco                                                | El navegador lo descarga de Vercel por HTTPS y desde ahí llama a la API con JSON                                                                                                                                                                                                                                              | Estado y reporte (#7, #16). Falta el detalle (#25)                                                                                                                   |
| API                   | Recibe reportes, los valida, frena el abuso y sirve el estado                                                                           | Recibe HTTPS del navegador. Escribe los reportes en PostgreSQL y lee el estado de la caché de Redis, o de la copia en memoria si no hay `REDIS_URL` o Redis falla (#37). Aplica los límites por dispositivo e IP con contadores en Redis, o en memoria sin `REDIS_URL` (#30). En el Corte 2 verifica el CAPTCHA con Turnstile | `/reports` con sus límites y `/status` (#5, #21, #30)                                                                                                                |
| Worker                | Recalcula el nivel de cada par de bancos desde PostgreSQL y lo deja en memoria. Con `REDIS_URL` también lo escribe en la caché de Redis | Corre dentro del proceso de la API. Lee PostgreSQL. Con `REDIS_URL` también escribe en Redis (#37)                                                                                                                                                                                                                            | Estado en memoria y, con `REDIS_URL`, en Redis, cada 30 s (#6, #21, #37)                                                                                             |
| PostgreSQL (Supabase) | Fuente de verdad: bancos, reportes y totales por hora                                                                                   | Solo la API y el worker se conectan, con una URL de conexión que vive en las variables de Render                                                                                                                                                                                                                              | Migrada y en producción (#8)                                                                                                                                         |
| Redis (Upstash)       | Estado temporal: caché del estado con 30 s de vida (#37) y contadores de los límites de reportes, con la vida de su ventana (#30)       | Solo la API y el worker se conectan, con TLS. Todo lo que guarda se puede reconstruir desde PostgreSQL                                                                                                                                                                                                                        | Caché del estado (#37) y contadores de límites (#30) hechos: la API los usa en Redis solo con `REDIS_URL`. Sin ella, cada instancia cuenta los límites en su memoria |
| Cloudflare Turnstile  | CAPTCHA invisible contra bots                                                                                                           | El navegador obtiene un token; la API lo verifica contra Cloudflare antes de aceptar el reporte                                                                                                                                                                                                                               | Corte 2 (#27)                                                                                                                                                        |
| Sentry                | Guarda los errores de la API y del navegador con su ruta y su traza                                                                     | La API le envía por HTTPS cada error que termina en 5xx, y el navegador sus errores sin capturar. Solo si `SENTRY_DSN` o `PUBLIC_SENTRY_DSN` están definidas                                                                                                                                                                  | Hecho en el código (#42). Falta el DSN real y ver un error provocado                                                                                                 |
| Better Stack          | Monitorea que la API responda y la mantiene despierta (D5)                                                                              | Llama a `GET /health` cada 30 s                                                                                                                                                                                                                                                                                               | Corte 2 (#43)                                                                                                                                                        |
| GitHub Actions        | CI en cada PR: lint, tipos, pruebas, build y arranque de la imagen, secretos y auditoría. CD al fusionar en `main`                      | Lee el repositorio. El job `deploy` llama al Deploy Hook de Render y prueba `/health` (D23)                                                                                                                                                                                                                                   | CI y CD activos (#41)                                                                                                                                                |

## Dónde vive el estado

PostgreSQL es la fuente de verdad: si se pierde, se pierde la historia. El estado de cada par de
bancos vive en la memoria del proceso y, con `REDIS_URL`, también en la caché de Redis (#37). Es un estado derivado: el worker lo recalcula desde
PostgreSQL en su primera pasada, apenas arranca el proceso. Por eso un reinicio no pierde datos.
Solo deja `GET /status` en 503 hasta que termina esa pasada.

La copia en memoria hace que la API tenga estado propio, y por eso hoy no se pueden agregar
instancias. Cada instancia tendría su propia copia y su propio worker. Además, dos pools con el
valor por defecto de `DB_POOL_MAX`, 10, pasan las 15 conexiones de Supabase (sección 8 de la
[propuesta](propuesta.md)). La caché de Redis (#37) ya deja que varias instancias lean el mismo estado, y con `REDIS_URL` también comparten los contadores de los límites (#30). Sin ella, cada instancia contaría los suyos.
Falta que un solo proceso corra el worker. Así la API queda sin estado propio y se puede escalar en horizontal (#36).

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

## Los tres flujos

**Enviar un reporte.** El navegador envía `POST /reports`. La API valida el cuerpo contra el esquema
y guarda el reporte en PostgreSQL. Antes de guardar, revisa el límite por IP y el límite por dispositivo y par (#30): con `REDIS_URL` los
cuenta en Redis, y si alguno se pasó responde 429 con `Retry-After`. Si el reporte no se guarda, devuelve
su unidad al contador. En el Corte 2 también verificará el token del CAPTCHA (#27). Un stream de Redis delante de
PostgreSQL queda como siguiente paso del análisis de escalabilidad (D21, #36).

**Calcular el estado.** Cada 30 s, el worker lee los reportes de PostgreSQL y recalcula el nivel de
cada par de bancos. Deja el resultado en memoria y, con `REDIS_URL`, lo escribe también en la
caché de Redis con 30 s de vida (#37).

**Ver el estado.** El navegador pide `GET /status`. Con `REDIS_URL`, la API lee la caché de Redis. Si la
llave no existe o Redis falla, responde desde la copia en memoria. Sin `REDIS_URL`, responde solo
desde la copia en memoria. En ningún caso consulta PostgreSQL.

## Si algo falla

Así responde el sistema hoy. La sección 7 de la [propuesta](propuesta.md) describe el plan con el
stream de Redis, que salió con D21.

| Falla                                        | Qué pasa hoy                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL no responde                       | `POST /reports` responde 503 y el reporte no se guarda: el formulario pide intentar de nuevo. El worker registra el error y conserva el último estado, así que `GET /status` sigue respondiendo. `GET /health` responde 503                                                                                                                                          |
| El contenedor se reinicia o Render lo duerme | Se pierde el estado en memoria. `GET /status` responde 503 hasta que termina la primera pasada del worker, salvo que Redis aún tenga la llave (vive 30 s). Los reportes no se pierden: están en PostgreSQL                                                                                                                                                           |
| Redis no responde                            | `GET /status` responde desde la copia en memoria del proceso y el worker sigue escribiendo: el error se registra y el cliente se reconecta solo. Los límites de reportes (#30) dejan pasar los reportes y lo registran, así que no hay límites mientras Redis esté caído. El respaldo más estricto y el modo degradado de PostgreSQL (#38) todavía no existen        |
| La API no responde o Render la durmió        | El navegador espera hasta 8 s. La pantalla de estado muestra «No pudimos cargar el estado. Intenta de nuevo.» y el formulario, «No pudimos enviar tu reporte. Intenta de nuevo.». Los reportes enviados antes están en PostgreSQL. Al despertar, la API recupera el estado como en la fila del reinicio. Better Stack (#43) existe para que Render no la duerma (D5) |
| Vercel no entrega el frontend                | El navegador no carga la aplicación y no hay nada que mostrar. La API y los datos siguen intactos, y quien ya tenía la página abierta puede seguir enviando reportes porque llama a la API directamente                                                                                                                                                              |
| Cloudflare Turnstile no responde             | Todavía no existe en el código (#27). La decisión de dejar pasar o frenar los reportes si Cloudflare cae pertenece a ese issue, y esta fila se completa cuando llegue                                                                                                                                                                                                |
| Sentry no responde                           | La API y el navegador siguen igual: el reporte de un error nunca cambia la respuesta ni la retrasa. Los errores que no alcanzaron a salir se pierden, y al cerrar, la API espera hasta 2 s a que salgan los pendientes. No hay cola persistente                                                                                                                      |
| Better Stack no responde                     | Todavía no existe (#43). Cuando exista, su caída no cambia la API: pierde el aviso de caídas y la llamada que mantiene despierto el servicio de Render (D5), así que Render puede dormirlo y vale la fila del reinicio                                                                                                                                               |
| GitHub Actions falla                         | No hay despliegue: la API de producción sigue con la versión anterior. El job `deploy` también falla si `/health` no responde 200 con el commit esperado (D23), y `main` no acepta un PR con `checks`, `docker`, `secrets` o `issue` en rojo                                                                                                                         |

Ante una falla de la base, la escritura prioriza la consistencia y la lectura, la disponibilidad:
`POST /reports` no finge que guardó, y `GET /status` sirve el último estado calculado.

`GET /health` consulta la base. Si PostgreSQL falla, un monitor marca toda la API como caída,
aunque `GET /status` siga respondiendo.

## Modelos de servicio

Ninguna pieza usa IaaS (infraestructura como servicio): nadie del equipo administra un servidor, un
sistema operativo ni una red. Cada plataforma se encarga de eso, y el equipo solo entrega código,
una imagen o datos.

| Pieza               | Plataforma            | Modelo | Qué administra la plataforma                                   | Qué administra el equipo                  | Por qué este modelo                                                                         |
| ------------------- | --------------------- | ------ | -------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| Frontend            | Vercel Hobby          | PaaS   | Build, CDN, HTTPS y dominio                                    | El código de SvelteKit                    | Archivos estáticos servidos desde la CDN aguantan un pico de lecturas sin ejecutar código   |
| API y worker        | Render (Docker)       | PaaS   | Servidor, red, HTTPS, reinicios y logs                         | El Dockerfile, el código y las variables  | Corre nuestra imagen sin administrar una máquina; el plan gratuito cubre un servicio        |
| Base de datos       | Supabase PostgreSQL   | DBaaS  | Instalación, respaldos, parches y disponibilidad de PostgreSQL | El esquema, las consultas y los datos     | Una base relacional administrada y gratuita para la fuente de verdad                        |
| Caché y límites     | Upstash Redis         | DBaaS  | Servidor de Redis, persistencia y TLS                          | Qué llaves se guardan y su tiempo de vida | Cobra por comando, así que sin tráfico no consume; no hay un servidor de Redis que mantener |
| CAPTCHA             | Cloudflare Turnstile  | SaaS   | Todo el servicio                                               | La clave del sitio y la verificación      | Construir un CAPTCHA propio no tiene sentido para el problema                               |
| Errores y monitoreo | Sentry y Better Stack | SaaS   | Todo el servicio                                               | Qué se envía y qué alerta                 | Usar el producto listo cuesta $0 en sus planes gratuitos                                    |
| CI/CD               | GitHub Actions        | SaaS   | Las máquinas que corren cada job                               | Los workflows en `.github/workflows/`     | Gratis en un repositorio público, junto al código (D6)                                      |

PaaS: plataforma como servicio. DBaaS: base de datos como servicio. SaaS: software como servicio.
Los límites de cada plan gratuito están en la sección 8 de la [propuesta](propuesta.md).
