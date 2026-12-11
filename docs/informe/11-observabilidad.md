# 11. Observabilidad

El sistema se observa por cuatro vías: los logs de la API, Sentry para los errores, Better Stack para
saber si la API responde, y las rutas `/health` y `/status`. La API publica además sus propias métricas para Prometheus.
Este texto resume la sección [errores y logs](../arquitectura.md#errores-y-logs) de la arquitectura y el
[contrato de la API](../api.md).

## Logs

- **Qué escribe.** La API usa el logger de Fastify (pino). Escribe una línea JSON por evento. Cada
  solicitud deja dos líneas con el mismo `reqId`: `incoming request`, con el método y la ruta, e
  `request completed`, con `res.statusCode` y `responseTime` en milisegundos. El campo `level` es numérico:
  30 es `info` y 50 es `error`.
- **Nivel.** La variable `LOG_LEVEL` lo fija (`info` por defecto). Un valor fuera de `fatal`, `error`,
  `warn`, `info`, `debug`, `trace` o `silent` detiene el arranque.
- **Dónde se ven.** En producción, en los logs del servicio de Render. En local, con `docker logs` o en
  la terminal de `pnpm dev`.
- **Eventos propios.** Cada falla que el sistema tolera deja una línea de nivel 50 con un mensaje fijo:

| Mensaje                                          | Cuándo                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| `status pass failed`                             | Una pasada del worker no pudo leer PostgreSQL. Se conserva el último estado |
| `database unreachable`                           | Una ruta recibió un error de conexión de la base y respondió 503            |
| `database health check failed`                   | `GET /health` no pudo consultar la base y respondió 503                     |
| `idle database connection failed`                | Una conexión inactiva del pool se cortó                                     |
| `redis connection failed`                        | El cliente de Redis no pudo conectar. Se reconecta solo                     |
| `rate limiter failed, using the memory fallback` | Redis no respondió en 500 ms y el límite contó ese reporte en memoria       |
| `rate limiter failed`                            | El límite no pudo contar o devolver una unidad. El reporte no se frena      |

Ejemplo real de las dos líneas de una solicitud (corrida local del 2026-12-10, sin los campos `pid` y
`hostname`):

```json
{"level":30,"reqId":"req-1","req":{"method":"GET","url":"/health","remoteAddress":"127.0.0.1"},"msg":"incoming request"}
{"level":30,"reqId":"req-1","res":{"statusCode":200},"responseTime":8.1,"msg":"request completed"}
```

Los logs de solicitud incluyen la dirección de quien llama (`remoteAddress`) y la URL. No se guardan en
PostgreSQL. Fastify no escribe el cuerpo de la solicitud, y los errores de configuración no imprimen
el DSN de Sentry ni la URL de Redis, porque llevan claves.

## Errores: Sentry

Sentry tiene un proyecto por componente: `api` (Node.js) y `web` (Svelte, navegador).

- **Qué se envía.** De la API, cada error que llega al manejador central y termina en 5xx, con su traza,
  la ruta como patrón (`/reports`, no la URL con parámetros), el método, el código de respuesta y el
  commit desplegado como `release`. También los fallos del proceso (`uncaughtException` y
  `unhandledRejection`): después de enviarlos, la API termina con código 1. Del navegador, los errores y las
  promesas rechazadas que nadie captura.
- **Qué no se envía.** Las respuestas 4xx, el cuerpo, las cabeceras, las cookies, la IP, el query string,
  las sesiones del navegador ni las trazas de rendimiento.
- **Sin la variable no hay envío.** Sin `SENTRY_DSN` (API, en Render) o `PUBLIC_SENTRY_DSN` (frontend, en
  Vercel) el código no hace nada. Un fallo de Sentry no cambia la respuesta de la API ni la retrasa.
- **Qué no llega a Sentry.** Un fallo de una pasada del worker se escribe en el log, no se envía a
  Sentry. El 503 de `/health` y de `/status` tampoco, porque esas rutas lo responden sin pasar por el
  manejador.
- **Error de prueba.** `pnpm --filter api sentry:check` envía un error deliberado con la ruta
  `/sentry-check`. En el navegador, `setTimeout(() => { throw new Error('Sentry check') })` en la consola
  del sitio.

**Comprobación.** El 2026-12-09 se provocó un error en cada proyecto de Sentry y los dos llegaron con su
ruta y su traza. API-1 salió de `pnpm --filter api sentry:check`, con la ruta `/sentry-check`, el método y
una traza legible hasta `error-reporter.ts`. WEB-1 salió de un error lanzado en la página publicada desde
un Chromium limpio. La evidencia está en el comentario del issue #42 que registra esa comprobación.

[PENDIENTE: la traza de la web sale minificada porque no se suben los source maps. Un bloqueador de
anuncios impide que el error llegue desde el navegador, salvo que se use la opción `tunnel` del SDK.]

## Estado de los servicios

| Señal                                                                         | Qué dice                                                                                                                                                                                       | Quién la mira                             |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `GET /health`                                                                 | 200 con `{"status":"ok","database":"ok"}` si la API llega a PostgreSQL, y con el `commit` desplegado en Render. 503 con `{"status":"error","database":"unreachable"}` si no. No consulta Redis | Better Stack, el job `deploy` y el equipo |
| `GET /status`                                                                 | 200 con el último estado calculado. 503 con `Cache-Control: no-store` hasta que termina la primera pasada del worker                                                                           | La pantalla de estado                     |
| Monitor de Better Stack                                                       | Llama a `/health` cada 3 minutos, el mínimo del plan gratuito (D5), y mantiene despierta la API de Render                                                                                      | El equipo, por correo                     |
| [Página de estado pública](https://monitor-caidas-bancarias.betteruptime.com) | Muestra el historial del monitor                                                                                                                                                               | Cualquiera, incluido el profesor          |
| `HEALTHCHECK` del Dockerfile                                                  | Llama a `/health` cada 30 s y marca el contenedor `healthy` o `unhealthy` en `docker ps`. Solo existe en local: Render no lo usa                                                               | Quien corre la imagen                     |
| Corrida de `deploy` en Actions                                                | Falla si `/health` no responde 200 con el commit fusionado en 15 minutos                                                                                                                       | El equipo, en la pestaña Actions          |

[PENDIENTE: falta la prueba de que una caída avisa al equipo por correo (#43). El monitor y la página
de estado ya existen.]

## Métricas

La API publica sus métricas en `GET /metrics`, en el formato de Prometheus (#44, D30). En producción la ruta
exige `METRICS_TOKEN` y, sin él, responde 404. Un tablero de Grafana, en `tooling/observabilidad/`, muestra
reportes por minuto, latencia p95, tasa de errores y de 429, aciertos de caché, atraso del worker y uso del
pool de conexiones. Cómo abrirlo está en [observabilidad](../observabilidad.md).

El 2026-12-11 el mismo tablero se importó en Grafana Cloud, que lee `GET /metrics` de la API de Render cada
minuto, con el token. Mostró latencia p95, tasa de errores y atraso del worker con datos de la API desplegada
([observabilidad](../observabilidad.md#ver-la-api-desplegada)).

[PENDIENTE: ver las gráficas de reportes por minuto y de 429 sobre la API desplegada: en la prueba todavía no
había reportes.]

El workflow `Metrics` de GitHub Actions mide el proceso del equipo (PR integrados y tiempo de los issues),
no el servicio. Está descrito en la sección 9.

## Cómo se ve una falla

Qué deja cada falla en las señales de arriba (comprobado en local el 2026-12-10 con la imagen del
Dockerfile; el procedimiento está en la [simulación de fallos](../ensayo/simulacion-de-fallos.md)):

| Falla                  | `/health` | `POST /reports`                 | `/status`                | Mensajes en el log                                                           |
| ---------------------- | --------- | ------------------------------- | ------------------------ | ---------------------------------------------------------------------------- |
| PostgreSQL no responde | 503       | 503                             | 200 con el último estado | `status pass failed`, `database unreachable`, `database health check failed` |
| Redis no responde      | 200       | 201, con límite por IP más bajo | 200                      | `redis connection failed`, `rate limiter failed, using the memory fallback`  |

Si la API se reinicia mientras la base sigue caída, `/status` responde 503 con `no-store` hasta que una
pasada del worker termine.

Fuentes: [arquitectura](../arquitectura.md#errores-y-logs), [contrato de la API](../api.md), decisiones
D5, D23 y D26 en [decisiones](../decisiones.md).
