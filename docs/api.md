# Contrato de la API

Qué entra y qué sale de cada endpoint de la API. El frontend (#7, #16), la API (#5, #20) y el
worker (#6, #21) programan contra este documento, así nadie espera a que otro termine.

- **Si el código y este documento no coinciden, el código está mal.** Un cambio del contrato entra
  en un PR que edita este archivo antes que el código.
- Todas las rutas reciben y devuelven JSON (`Content-Type: application/json`).
- Las fechas van en ISO 8601 y en UTC, por ejemplo `2026-10-28T14:05:30.000Z`. El frontend las
  muestra en la hora de Venezuela.
- Los identificadores (bancos, tipos de falla, niveles) son texto fijo en minúsculas. Los textos
  para personas van en español.
- El frontend copia las listas cerradas en `apps/web/src/lib/`. Un PR que cambie una lista aquí
  cambia también esa copia.

| Método | Ruta       | Para qué                                       | Issue   |
| ------ | ---------- | ---------------------------------------------- | ------- |
| `POST` | `/reports` | Guardar un reporte de una persona              | #5      |
| `GET`  | `/status`  | Leer el nivel de cada par de bancos            | #6, #21 |
| `GET`  | `/health`  | Saber si la API y la base de datos están vivas | #20     |
| `GET`  | `/metrics` | Dar las métricas de la API a Prometheus        | #44     |

## Listas cerradas

Todo lo demás usa estas listas. El esquema de datos (#4) y la semilla de bancos usan los mismos
identificadores.

### Bancos del MVP

| `id`         | Nombre                            |
| ------------ | --------------------------------- |
| `venezuela`  | Banco de Venezuela                |
| `banesco`    | Banesco                           |
| `mercantil`  | Mercantil                         |
| `provincial` | BBVA Provincial                   |
| `bnc`        | Banco Nacional de Crédito         |
| `bancamiga`  | Bancamiga                         |
| `bdt`        | Banco Digital de los Trabajadores |
| `bancaribe`  | Bancaribe                         |
| `exterior`   | Banco Exterior                    |
| `plaza`      | Banco Plaza                       |

Son 10 bancos, así que hay 100 pares origen → destino. El par de un banco consigo mismo cuenta: una
transferencia de Banesco a Banesco también puede fallar.

### Tipos de falla

| `type`           | Qué ve la persona                                  |
| ---------------- | -------------------------------------------------- |
| `no_sale`        | El pago no sale: el banco de origen lo rechaza     |
| `sale_no_llega`  | El pago sale de mi cuenta pero no llega al destino |
| `error_app`      | La app o la web del banco da error o no abre       |
| `punto_de_venta` | El punto de venta rechaza la tarjeta o no responde |

### Niveles de un par

| `level`              | Qué muestra la pantalla |
| -------------------- | ----------------------- |
| `normal`             | Normal                  |
| `posibles_problemas` | Posibles problemas      |
| `muchos_reportes`    | Muchos reportes         |

El umbral que separa un nivel de otro lo decide el worker (#6, #33) y no forma parte del contrato:
puede cambiar sin tocar el frontend. Sobre el conteo de 15 minutos, los umbrales fijos son: 0
reportes es `normal`, de 1 a 4 es `posibles_problemas` y 5 o más es `muchos_reportes` (decisión D19
en [`decisiones.md`](decisiones.md)). Cuando el par tiene historial suficiente, además compara con su
línea base por hora (decisión D20): el promedio de reportes por ventana de 15 minutos a esa hora del
día (hora de Venezuela, UTC-4) en los últimos 14 días, con reportes en al menos 3 días distintos a
esa hora. Con línea base, un par pasa a `posibles_problemas` solo si supera el umbral fijo y llega a 2
veces su línea base, y a `muchos_reportes` solo si supera el fijo y llega a 4 veces. Con historial
corto se usan solo los umbrales fijos. El texto de `message` no cambia: solo cuenta personas (R4).

## Errores

Todas las respuestas de error tienen la misma forma, que es la de Fastify:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "body/type must be equal to one of the allowed values"
}
```

- `statusCode` repite el código HTTP.
- `message` explica qué falló. Sirve para el log y para depurar; el frontend no lo muestra tal cual.
- En un 5xx que la API no traduce, `message` es siempre `Unexpected error. Try again later.` y el cuerpo no
  lleva el texto ni el código del error. El detalle queda en el log y en Sentry (#32, [seguridad](seguridad.md)).
- Fastify puede agregar `code` (por ejemplo `FST_ERR_VALIDATION`). El frontend no depende de él.

| Código | Cuándo                                                                                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | El cuerpo no cumple el esquema o nombra un banco que no existe                                                                                                    |
| `403`  | El token de Turnstile falta o Cloudflare lo rechazó (#27). No lleva `Retry-After`: el formulario pide otro token y la persona lo intenta de nuevo                 |
| `404`  | La ruta no existe                                                                                                                                                 |
| `429`  | El reporte pasó el límite por dispositivo o por IP (#30). Incluye la cabecera `Retry-After` con los segundos que faltan, para que el frontend diga cuánto esperar |
| `500`  | Error inesperado de la API                                                                                                                                        |
| `503`  | La base de datos no responde, o el estado todavía no se ha calculado                                                                                              |

## CORS

El frontend vive en otro dominio (Vercel), así que el navegador pide permiso antes de llamar a la
API.

- La API solo acepta el origen que dice la variable `CORS_ORIGIN`, por ejemplo la URL de Vercel. Sin
  esa variable, CORS queda apagado y el navegador bloquea las llamadas desde otro dominio.
- Antes de cada `POST /reports` con `Content-Type: application/json`, el navegador manda una
  petición `OPTIONS` (preflight). La API la responde con `204` y las cabeceras
  `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods` y `Access-Control-Allow-Headers`. Lo
  hace `@fastify/cors`, registrado en `apps/api/src/app.ts`.
- Todas las respuestas llevan `Access-Control-Allow-Origin` con el valor de `CORS_ORIGIN`. Si la
  llamada viene de otro dominio, ese valor no coincide y el navegador descarta la respuesta.
- `POST /reports` lleva la cabecera `X-Device-Id`, así que el preflight debe permitirla. La API
  configura `allowedHeaders` con `Content-Type` y `X-Device-Id`. Una cabecera que no esté en esa
  lista hace que el navegador bloquee la llamada.
- El navegador no deja leer `Retry-After` por defecto. La API la expone con `exposedHeaders:
['Retry-After']`, para que el frontend lea los segundos del `429`.
- CORS lo aplica el navegador: no frena a un script o a `curl`. Contra el abuso están los límites de
  [`POST /reports`](#post-reports) (#30).
- Las pruebas de estas reglas están en `apps/api/src/cors.test.ts`.

## Identificador del dispositivo

El límite de un reporte por dispositivo (R2) necesita reconocer al mismo dispositivo sin pedir
cuenta. Por eso el frontend manda un identificador en la cabecera `X-Device-Id` de `POST /reports`.
Este contrato va antes que el código: el frontend y la API se programan contra lo que dice aquí.

- **Formato.** Un UUID versión 4 en texto, por ejemplo `3f9c1c6e-8a4b-4d2e-9b7a-5c1e2f0a8d44`. La
  API lo acepta si cumple `/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i`.
- **Quién lo crea.** La aplicación web lo crea una sola vez con `crypto.randomUUID()` y lo guarda en
  `localStorage` con la clave `mcb-device-id`. Después manda el mismo valor en cada reporte.
- **No es un secreto ni una cuenta.** No identifica a una persona y no hay nada que iniciar o
  recuperar (R2: sin cuenta). La API no lo guarda en PostgreSQL ni lo une al reporte. Solo forma
  parte de la llave de un contador en Redis, que vence con la ventana del límite (ver
  [Datos](datos.md#redis-los-contadores-de-límites)).
- **Cabecera ausente o mal formada.** La API la trata como "sin dispositivo". No responde un error:
  aplica solo el límite por IP.
- **Es un identificador de mejor esfuerzo.** Una persona puede borrar `localStorage`, usar otro
  navegador o inventar un UUID, y así obtener otro identificador. Por eso el límite por dispositivo
  no es la única defensa: el límite por IP lo acota y el CAPTCHA invisible de Turnstile
  ([ver abajo](#verificación-de-turnstile)) lo completa.
- **El banco que la persona elige.** La pantalla de estado guarda en `localStorage`, con la clave
  `mcb-my-bank`, el último banco que la persona elige en la lista «Elige un banco». No se manda a la
  API y ningún endpoint lo lee. Sirve para abrir la pantalla en ese banco cuando el enlace no trae
  `?banco=`. Un enlace con `?banco=` siempre manda sobre el valor guardado.

## `POST /reports`

Guarda un reporte. No pide cuenta (R2). Pide el token del CAPTCHA invisible de Turnstile, que la
persona no ve (R5, #27).

### Petición

```json
{
  "origin": "banesco",
  "destination": "mercantil",
  "type": "sale_no_llega",
  "turnstileToken": "0.AbC...xYz"
}
```

| Campo            | Tipo  | Regla                                                                                                                                                 |
| ---------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `origin`         | texto | Obligatorio. Un `id` de la lista de bancos                                                                                                            |
| `destination`    | texto | Obligatorio. Un `id` de la lista de bancos                                                                                                            |
| `type`           | texto | Obligatorio. Un `type` de la lista de fallas                                                                                                          |
| `turnstileToken` | texto | El token de Turnstile, de 2048 caracteres como máximo. La API lo exige solo si tiene `TURNSTILE_SECRET_KEY` ([ver abajo](#verificación-de-turnstile)) |

No se aceptan campos de más: un cuerpo con otro campo devuelve `400`.

| Cabecera      | Regla                                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `X-Device-Id` | Opcional. El UUID v4 del dispositivo ([ver arriba](#identificador-del-dispositivo)). Sin ella, o mal formada, solo rige el límite por IP |

### Verificación de Turnstile

Este contrato va antes que el código (#27). El frontend y la API se programan contra lo que dice aquí.

- **Dónde va el token.** En el campo `turnstileToken` del cuerpo, no en una cabecera. Así el
  esquema del cuerpo lo valida con el resto de los campos, y el preflight de CORS no cambia
  (`allowedHeaders` sigue con `Content-Type` y `X-Device-Id`).
- **Quién lo crea.** El navegador, con el widget de Turnstile que carga `/reportar` desde
  `challenges.cloudflare.com`. La persona no hace nada: el widget corre solo y no se ve. El token
  sirve una vez y vence a los 5 minutos, así que el formulario pide uno nuevo después de cada envío,
  sea cual sea la respuesta.
- **Cómo lo verifica la API.** Antes de los límites, hace `POST` a
  `https://challenges.cloudflare.com/turnstile/v0/siteverify` con `TURNSTILE_SECRET_KEY`, el token y
  la IP de quien llama. Espera 3 segundos como máximo.
- **Orden.** Primero se valida el cuerpo (`400`). Después se verifica el token (`403`). Después
  rigen los [límites](#límites) (`429`) y por último se guarda. Un reporte que el token rechaza no
  consume unidades de los contadores.
- **Token ausente o rechazado.** La API responde `403` y no guarda nada. Cloudflare rechaza un token
  inventado, vencido o ya usado.
- **Si Cloudflare no responde.** Un tiempo agotado, una red caída, una respuesta `5xx` o ilegible,
  o un error `internal-error` o de la clave secreta (`missing-input-secret`,
  `invalid-input-secret`) cuentan como "no responde". El reporte pasa sin token válido, pero cada IP
  acepta como máximo `RATE_LIMIT_FALLBACK_IP_MAX` reportes (10 por defecto) en su ventana, porque
  nadie comprobó que sea una persona. La API registra el fallo
  (`turnstile verification failed, using the lower limit`), sin el token ni la clave. Es el plan de
  la sección 7 de la [propuesta](propuesta.md), igual que el de Redis (D27).
- **Sin `TURNSTILE_SECRET_KEY`.** La API no verifica nada: acepta el reporte con o sin
  `turnstileToken` y lo ignora. Al arrancar registra un aviso (`TURNSTILE_SECRET_KEY is not set`).
  Sirve para desarrollar y para no romper producción antes de crear las claves. Con la clave puesta,
  el token es obligatorio.
- **Sin `PUBLIC_TURNSTILE_SITE_KEY` el frontend no lo envía.** Las dos claves deben ponerse juntas:
  la del sitio en Vercel y la secreta en Render. Con una sola, o los reportes pierden la defensa
  (solo la del sitio), o la API los rechaza porque el formulario no manda token (solo la secreta).

### Límites

Antes de guardar, la API cuenta cada reporte contra dos límites. Los dos son de ventana fija: el
primer reporte de una llave abre la ventana, y el contador vuelve a cero cuando la ventana termina.

| Límite      | Qué cuenta                                   | Máximo      | Ventana    | Variables de entorno                                            |
| ----------- | -------------------------------------------- | ----------- | ---------- | --------------------------------------------------------------- |
| Dispositivo | El `X-Device-Id` con el par origen → destino | 1 reporte   | 15 minutos | `RATE_LIMIT_DEVICE_WINDOW_SECONDS` (900)                        |
| IP          | La dirección IP de quien llama               | 60 reportes | 15 minutos | `RATE_LIMIT_IP_MAX` (60) y `RATE_LIMIT_IP_WINDOW_SECONDS` (900) |

- **Orden.** La API revisa primero la IP. Después revisa el dispositivo, y solo si la cabecera
  `X-Device-Id` es válida. La validación del cuerpo ocurre antes de los dos.
- **Una persona puede reportar otro par.** El límite por dispositivo incluye el par de bancos: el
  mismo dispositivo puede reportar otro par, y puede repetir el mismo par cuando pasa la ventana.
- **La IP es la de quien llama, no la del proxy.** Render pone un proxy delante de la API.
  `TRUST_PROXY_HOPS` (por defecto 1) dice cuántos proxies hay, para que la API lea la IP real. Los
  valores y su efecto están en [Contenedor](contenedor.md#variables-de-entorno).
- **Dónde viven los contadores.** Con `REDIS_URL`, en Redis: todas las instancias de la API los
  comparten. Sin ella, en la memoria de cada proceso, y cada instancia cuenta por su lado. Las
  llaves y su vida están en [Datos](datos.md#redis-los-contadores-de-límites).
- **Un reporte que no se guarda devuelve su unidad.** Si la API rechaza el reporte o no puede
  guardarlo (por ejemplo, un `503` porque PostgreSQL no responde), devuelve a los contadores las
  unidades que ese reporte consumió. Así, reintentar no cuenta doble.
- **Si Redis falla, el límite por IP es más estricto.** Si Redis no responde o tarda más de 500 ms,
  la API cuenta ese reporte en su memoria y registra el fallo
  (`rate limiter failed, using the memory fallback`). Los reportes siguen entrando, pero cada IP
  acepta como máximo `RATE_LIMIT_FALLBACK_IP_MAX` reportes (10 por defecto) en su ventana, porque
  cada instancia cuenta por su lado. El límite por dispositivo y par no cambia. Cada reporte prueba
  Redis primero, así que los contadores vuelven a Redis cuando responde (#38, D27).

### Respuesta `201 Created`

El reporte guardado, con su identificador y la hora en que la API lo recibió:

```json
{
  "id": 1834,
  "origin": "banesco",
  "destination": "mercantil",
  "type": "sale_no_llega",
  "createdAt": "2026-10-28T14:05:12.483Z"
}
```

### Respuestas de error

`400`: tipo de falla inválido.

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "body/type must be equal to one of the allowed values"
}
```

`400`: banco que no existe.

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Unknown bank in origin or destination"
}
```

`400`: falta un campo.

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "body must have required property 'destination'"
}
```

`403`: falta el token, con `TURNSTILE_SECRET_KEY` puesta.

```json
{
  "statusCode": 403,
  "error": "Forbidden",
  "message": "The Turnstile token is missing."
}
```

`403`: Cloudflare rechazó el token (inventado, vencido o ya usado).

```json
{
  "statusCode": 403,
  "error": "Forbidden",
  "message": "The Turnstile token was rejected."
}
```

`429`: ese dispositivo ya reportó ese par en la ventana.

```json
{
  "statusCode": 429,
  "error": "Too Many Requests",
  "message": "You already reported this pair. Try again later."
}
```

`429`: esa IP pasó su máximo de reportes en la ventana.

```json
{
  "statusCode": 429,
  "error": "Too Many Requests",
  "message": "Too many reports from this network. Try again later."
}
```

Las dos respuestas `429` llevan la cabecera `Retry-After` con un entero: los segundos que faltan
para que termine la ventana que bloqueó el reporte, como mínimo 1.

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 540
```

El frontend lee `Retry-After` y le dice a la persona cuántos segundos esperar (o cuántos minutos,
si son 60 o más). Si la cabecera falta o no es un número, muestra un mensaje general. El `message`
sirve para el log y para depurar, no para mostrarlo.

`503`: la base de datos no responde. El frontend pide intentarlo de nuevo en unos segundos.

## `GET /status`

El nivel de cada par de bancos, calculado con los reportes de los últimos 15 minutos (R1). El
worker lo recalcula cada cierto tiempo (#21); esta ruta devuelve el último cálculo y no consulta la
base de datos.

La API responde desde la copia en memoria del proceso. El `200` lleva
`Cache-Control: public, max-age=0, s-maxage=10, stale-while-revalidate=10`, así que una caché
compartida, como la CDN de Vercel delante de `/api/status`, lo guarda 10 s. El `503` lleva
`Cache-Control: no-store`. La justificación está en
[Datos](datos.md#la-caché-del-estado-la-cdn-de-vercel) (D26).

### Respuesta `200 OK`

```json
{
  "updatedAt": "2026-10-28T14:05:30.000Z",
  "windowMinutes": 15,
  "pairs": [
    {
      "origin": "banesco",
      "destination": "mercantil",
      "level": "muchos_reportes",
      "reports": 12,
      "message": "12 personas reportan problemas con pagos de Banesco a Mercantil en los últimos 15 minutos"
    },
    {
      "origin": "venezuela",
      "destination": "banesco",
      "level": "posibles_problemas",
      "reports": 1,
      "message": "1 persona reporta problemas con pagos de Banco de Venezuela a Banesco en los últimos 15 minutos"
    },
    {
      "origin": "mercantil",
      "destination": "provincial",
      "level": "normal",
      "reports": 0,
      "message": "Sin reportes en los últimos 15 minutos"
    }
  ]
}
```

| Campo                 | Qué es                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `updatedAt`           | Hora del último cálculo. El frontend avisa si es vieja (#26, Corte 2)                                                                                                                       |
| `windowMinutes`       | Tamaño de la ventana que se contó, en minutos                                                                                                                                               |
| `pairs`               | Los 100 pares, de más a menos reportes. Si dos tienen los mismos, por `origin` y luego por `destination`, en orden alfabético del `id`, para que la lista no cambie de orden entre recargas |
| `pairs[].origin`      | `id` del banco de origen                                                                                                                                                                    |
| `pairs[].destination` | `id` del banco de destino                                                                                                                                                                   |
| `pairs[].level`       | Un `level` de la lista de niveles                                                                                                                                                           |
| `pairs[].reports`     | Reportes del par en la ventana                                                                                                                                                              |
| `pairs[].message`     | El texto que muestra la pantalla, tal cual                                                                                                                                                  |

### El texto de `message` (R4)

La aplicación **nunca dice que un banco está caído**: solo cuenta reportes. El texto depende solo del
número de reportes, no del nivel:

| `reports` | `message`                                                                                   |
| --------- | ------------------------------------------------------------------------------------------- |
| `0`       | `Sin reportes en los últimos 15 minutos`                                                    |
| `1`       | `1 persona reporta problemas con pagos de {origen} a {destino} en los últimos 15 minutos`   |
| `N > 1`   | `N personas reportan problemas con pagos de {origen} a {destino} en los últimos 15 minutos` |

`{origen}` y `{destino}` son los nombres de la lista de bancos, no los `id`.

### Respuesta `503 Service Unavailable`

Solo justo después de arrancar, antes de que termine el primer cálculo:

```json
{
  "statusCode": 503,
  "error": "Service Unavailable",
  "message": "Status has not been computed yet"
}
```

## `GET /metrics`

Lo lee Prometheus (#44, D30). No es parte del contrato con el frontend y no devuelve JSON: responde
texto en el formato de exposición de Prometheus (`Content-Type: text/plain; version=0.0.4`). Solo
trae cantidades agregadas, sin dispositivos, direcciones IP ni contenido de reportes. La respuesta
lleva `Cache-Control: no-store`.

| Entorno                                           | `METRICS_TOKEN`     | Respuesta                                                |
| ------------------------------------------------- | ------------------- | -------------------------------------------------------- |
| Producción (la imagen fija `NODE_ENV=production`) | sin definir         | `404`, como cualquier ruta desconocida                   |
| Cualquiera                                        | 16 o más caracteres | `200` con `Authorization: Bearer <token>`; sin él, `401` |
| Fuera de producción                               | sin definir         | `200`, sin cabecera                                      |

## `GET /health`

Lo llaman el monitor de disponibilidad (#43), el chequeo de Render (#8), el CI y la prueba después
del despliegue (#41). Hace una consulta mínima a PostgreSQL (`select 1`) para saber si la base
responde.

### Respuesta `200 OK`

```json
{ "status": "ok", "database": "ok" }
```

En Render, la respuesta trae además el campo `commit`: el SHA completo del commit desplegado, que
Render pone en la variable `RENDER_GIT_COMMIT`. Fuera de Render la variable no existe y el campo no
aparece.

```json
{ "status": "ok", "database": "ok", "commit": "7c10c71a2b3c4d5e6f708192a3b4c5d6e7f80912" }
```

El job `deploy` del CI compara `commit` con el commit fusionado. Así distingue la versión
nueva de la anterior, que Render mantiene viva hasta que la nueva arranca.

### Respuesta `503 Service Unavailable`

La API está viva pero la base de datos no responde:

```json
{ "status": "error", "database": "unreachable" }
```
