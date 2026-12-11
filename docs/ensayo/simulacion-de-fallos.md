# Simulación de fallos y auditoría

Guion para el segundo corte, cuando el profesor puede pedir logs, auditar el pipeline o simular fallos
(enunciado, sección 9). Cada integrante debe poder hacer las tres partes: mostrar los logs, mostrar el
pipeline y decir qué pasa si cae la base, la caché o el worker. Dura unos 10 minutos.

Los comportamientos de este guion salen de [arquitectura](../arquitectura.md#si-algo-falla) y del código de
[`apps/api/src/`](../../apps/api/src). Se comprobaron en local el 2026-12-10 con la imagen del
[Dockerfile](../../apps/api/Dockerfile) contra PostgreSQL 17 y Redis 7 (ver "Qué se comprobó").

## Reglas

- **Los fallos se simulan en local, no en producción.** No se corta la base ni Redis de producción en
  vivo: son servicios administrados compartidos, y una prueba así deja la demo sin sistema. Si el profesor
  pide simular un fallo, se hace en local con esta guía y se explica qué haría producción.
- **Producción solo se lee:** logs de Render, Actions, la página de estado de Better Stack y `/health`.
- **El `.env` y los secretos no se abren en pantalla.** Los comandos de abajo no los muestran.

## Antes de empezar

Cada integrante necesita, en su máquina: Docker, Node 24, pnpm (`corepack enable`), `jq` y `gh` con sesión
iniciada (`gh auth status`). Desde la raíz del repositorio:

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env              # solo la primera vez; nunca subas .env
docker compose up -d --wait           # PostgreSQL en :5432 y Redis en :6379
pnpm --filter api migrate up          # crea las tablas (usa DATABASE_URL del .env)
docker build -f apps/api/Dockerfile -t mcb-api .
docker run -d --name mcb-api --network host \
  -e DATABASE_URL=postgresql://mcb:mcb@localhost:5432/mcb \
  -e REDIS_URL=redis://localhost:6379 \
  -e STATUS_INTERVAL_MS=5000 \
  mcb-api
```

- `STATUS_INTERVAL_MS=5000` hace que el worker recalcule cada 5 s en vez de 30 s, para que el fallo se vea
  rápido. Es el mismo código.
- `--network host` funciona en Linux. En macOS o Windows usa `-p 3000:3000` y `host.docker.internal` en vez de
  `localhost` en las dos URL.
- Si el puerto 5432 o el 6379 están ocupados, detén lo que los usa antes de levantar `compose`.

Prepara dos variables para enviar reportes. Cada dispositivo puede reportar un par una vez cada 15 minutos,
así que cada fallo usa un dispositivo distinto:

```sh
API=localhost:3000
D1=3f9c1c6e-8a4b-4d2e-9b7a-5c1e2f0a8d44
D2=4a9c1c6e-8a4b-4d2e-9b7a-5c1e2f0a8d45
D3=5a9c1c6e-8a4b-4d2e-9b7a-5c1e2f0a8d46
D4=6a9c1c6e-8a4b-4d2e-9b7a-5c1e2f0a8d47
post() { curl -s -w ' -> %{http_code}\n' --max-time 8 -X POST $API/reports \
  -H 'content-type: application/json' -H "X-Device-Id: $1" \
  -d "{\"origin\":\"banesco\",\"destination\":\"$2\",\"type\":\"sale_no_llega\"}"; }
```

Comprueba que todo responde antes de simular nada:

```sh
curl -s $API/health      # {"status":"ok","database":"ok"}
post $D1 mercantil       # 201 con el reporte guardado
post $D1 mercantil       # 429: el mismo dispositivo ya reportó ese par
```

## Parte 1. Mostrar los logs

**Producción.** Panel de Render, servicio de la API, pestaña "Logs". Cada solicitud deja dos líneas JSON
con el mismo `reqId`. Dilo así: "el logger de Fastify escribe una línea por evento, con nivel, método,
ruta, código de respuesta y duración".

**Local.** El mismo formato, con la imagen:

```sh
# Las solicitudes con su código y su duración en ms
docker logs mcb-api 2>&1 | jq -R -c 'fromjson? | select(.msg=="request completed") | {id:.reqId, status:.res.statusCode, ms:.responseTime}'
# Solo los errores (nivel 50), agrupados por mensaje
docker logs mcb-api 2>&1 | jq -R -r 'fromjson? | select(.level==50) | .msg' | sort | uniq -c
# Seguir el log mientras se hace una solicitud
docker logs -f --since 1m mcb-api
```

El nivel es numérico: 30 es `info` y 50 es `error`. Los mensajes de error propios están en la
[sección 11 del informe](../informe/11-observabilidad.md#logs).

**Errores (Sentry).** [PENDIENTE: se completa al cerrar #42. Con el DSN real en Render, mostrar el
proyecto `api` de Sentry con el error de `pnpm --filter api sentry:check`: ruta `/sentry-check` y traza.]
Sin Sentry, la respuesta correcta es: "el código envía los 5xx a Sentry si `SENTRY_DSN` está definida; hoy
la evidencia en el panel falta".

**Estado de servicios.** La [página de estado de Better Stack](https://monitor-caidas-bancarias.betteruptime.com)
y `curl -s https://monitor-caidas-bancarias.onrender.com/health`. Si la API está dormida, la primera
respuesta puede tardar 50 s o más.

## Parte 2. Mostrar el pipeline

Todo es de solo lectura. Reemplaza `<id>` por el número de una corrida:

```sh
gh run list --workflow=ci.yml --branch main --limit 5   # corridas del CI en main
gh run view <id>                                        # jobs de una corrida: checks, docker, secrets, deploy
gh run view <id> --log --job=<id-del-job-deploy> | tail -30   # el despliegue y la prueba de /health
gh pr checks <número-de-un-pr>                          # los checks de un PR
gh secret list                                          # solo los nombres de los secretos, nunca el valor
gh api repos/odjaramillo/monitor-caidas-bancarias/branches/main/protection \
  -q '{checks: .required_status_checks.contexts, strict: .required_status_checks.strict, admins: .enforce_admins.enabled}'
```

Qué debe verse el 2026-12-10: la corrida `48616852031` de `main` con `checks`, `docker`, `secrets` y `deploy` en verde;
`gh secret list` con `RENDER_DEPLOY_HOOK_URL`; y la protección con `checks`, `docker`, `secrets` e `issue`, `strict` y `admins`
en `true`.

Recorrido sugerido, en este orden:

1. Abre [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) y señala los cuatro jobs y el disparador
   (`pull_request` y `push` a `main`).
2. Muestra que `deploy` tiene `needs: [checks, docker, secrets]` y `if` solo para el push a `main`.
3. Muestra el paso del Deploy Hook (el secreto se lee del entorno y nunca se imprime) y el bucle de `/health`
   que exige el `commit` fusionado.
4. Abre un PR fusionado y sus checks, y la tabla de [calidad](../calidad.md): cada regla, su control y la
   prueba de que falla.

## Parte 3. Qué pasa si cae algo

En cada fallo: provócalo, mira lo que responde el sistema, mira el log y recupéralo. Los comandos de
`docker compose` cortan y devuelven el servicio sin tocar los datos.

### Fallo 1. Cae Redis (la caché de los límites)

```sh
docker compose stop redis
post $D2 mercantil                  # sigue aceptando reportes
curl -s -o /dev/null -w 'status -> %{http_code}\n' $API/status    # no cambia
curl -s -w ' <- health %{http_code}\n' $API/health                # no depende de Redis
docker logs mcb-api 2>&1 | jq -R -r 'fromjson? | select(.level==50) | .msg' | sort | uniq -c
```

Qué debe verse:

| Comando              | Resultado                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `post $D2 mercantil` | `201` con el reporte guardado                                                                            |
| `GET /status`        | `200`                                                                                                    |
| `GET /health`        | `200` con `{"status":"ok","database":"ok"}`                                                              |
| Mensajes de nivel 50 | `redis connection failed` (el cliente reintenta solo) y `rate limiter failed, using the memory fallback` |

Qué decir: "los reportes no se pierden y el estado no cambia, porque `GET /status` sale de la memoria y no
usa Redis. Cada reporte prueba Redis primero y, si no responde en 500 ms, cuenta el límite en la memoria de
la instancia, con un máximo por IP más bajo: `RATE_LIMIT_FALLBACK_IP_MAX`, 10 por defecto. Cada fallo queda en el log
(D27)". Lo que cuesta: con varias instancias, cada una cuenta por su lado.

Recuperación: `docker compose start redis`. El siguiente reporte vuelve a contar en Redis.

### Fallo 2. Cae PostgreSQL

```sh
docker compose stop postgres
sleep 7                               # una pasada del worker (cada 5 s) falla
post $D3 bnc                          # no se puede guardar
curl -s -w ' <- health %{http_code}\n' $API/health
curl -s -o /dev/null -w 'status -> %{http_code}\n' $API/status    # sirve el último estado
docker logs mcb-api 2>&1 | jq -R -r 'fromjson? | select(.level==50) | .msg' | sort | uniq -c
```

| Comando              | Resultado                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `post $D3 bnc`       | `503` con `Database unavailable, try again in a few seconds`. El reporte no se guarda                            |
| `GET /health`        | `503` con `{"status":"error","database":"unreachable"}`                                                          |
| `GET /status`        | `200`: el worker conserva el último estado                                                                       |
| Mensajes de nivel 50 | `status pass failed`, `database unreachable`, `database health check failed` y `idle database connection failed` |

Qué decir: "la escritura prioriza la consistencia y la lectura, la disponibilidad: `POST /reports` no finge que
guardó, y `GET /status` sirve el último estado calculado. `/health` sí consulta la base, así que un monitor
marca la API como caída aunque `/status` responda". Si la base falla, el límite devuelve la unidad del reporte,
así que reintentar no cuenta doble.

Recuperación: `docker compose start postgres`. La siguiente pasada del worker y la siguiente consulta de
`/health` ya responden bien. Espera unos segundos a que el contenedor esté `healthy` (`docker compose ps`).

### Fallo 3. Cae el worker (o el contenedor)

El worker no es un proceso aparte: corre dentro de la API (D1). Por eso hay dos formas de "caerlo", y las dos
se muestran:

1. **Una pasada falla.** Es lo que se vio en el fallo 2: el worker registra `status pass failed`, conserva el
   último estado y reintenta en la pasada siguiente.
2. **El proceso se reinicia.** Se pierde el estado en memoria. Con la base disponible, la primera pasada lo
   reconstruye apenas arranca. Para ver el 503, reinicia con la base apagada:

```sh
docker compose stop postgres
docker restart mcb-api
sleep 3
curl -s -i $API/status | sed -n '1,3p'     # HTTP 503 y cache-control: no-store
docker compose start postgres
sleep 8
curl -s -o /dev/null -w 'status -> %{http_code}\n' $API/status     # vuelve a 200
```

Qué decir: "los reportes no se pierden, están en PostgreSQL. El estado es derivado: el worker lo recalcula
desde la base en su primera pasada. Mientras no termina, `GET /status` responde 503 con `no-store` y la CDN no
guarda ese 503". En producción, esto es lo que pasa cuando Render reinicia o duerme el contenedor.

Si el estado envejece, a los 3 minutos la pantalla muestra una nota naranja con «Estos datos pueden estar desactualizados.», la hora de los datos y un botón para consultar de nuevo (#26, #165).

### Fallo 4. La API de Render duerme

No se simula en local. Qué decir: "el plan gratuito de Render duerme el servicio tras 15 minutos sin
tráfico y la primera petición tarda 50 s o más. Better Stack llama a `/health` cada 3 minutos para que no
duerma (D5). La pantalla espera hasta 8 s y muestra «No pudimos cargar el estado. Intenta de nuevo.»".
Recuperación: la API despierta y recupera el estado como en el fallo 3.

### Otros fallos (se explican, no se provocan)

- **Turnstile no responde:** con `TURNSTILE_SECRET_KEY`, la API espera 3 s a Cloudflare. Si no responde, el
  reporte pasa con el límite por IP más bajo (`RATE_LIMIT_FALLBACK_IP_MAX`, 10) y el error queda en el log, sin
  el token ni la clave. [PENDIENTE: las claves no están en producción todavía, así que hoy no se ve ahí.]
- **Sentry no responde:** la API no cambia su respuesta ni se retrasa. Los errores que no salieron se
  pierden, y al cerrar espera hasta 2 s a que salgan los pendientes.
- **Better Stack no responde:** no cambia la API. Se pierde el aviso y la llamada que la mantiene despierta.
- **GitHub Actions falla:** no hay despliegue, y la API sigue con la versión anterior.

## Limpieza

```sh
docker rm -f mcb-api
docker compose down -v     # borra PostgreSQL y Redis locales con sus datos
```

Para repetir el ensayo sin reconstruir todo, deja `compose` arriba y borra solo los contadores:
`docker compose exec redis redis-cli FLUSHALL` (solo en local).

## Qué se comprobó

El 2026-12-10, con la imagen construida desde el commit actual, PostgreSQL 17 y Redis 7 en contenedores
(los mismos servicios de `compose.yaml`, detenidos y arrancados con `docker stop` y `docker start`), la API con
`STATUS_INTERVAL_MS=5000`:

| Paso                                                   | Observado                                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `GET /health` y `GET /status` con todo arriba          | 200 y 200                                                                                        |
| Reporte nuevo, y el mismo par con el mismo dispositivo | 201, y 429 `You already reported this pair. Try again later.`                                    |
| Redis detenido: reporte, `/status`, `/health`          | 201, 200, 200. Log: `redis connection failed` y `rate limiter failed, using the memory fallback` |
| Redis de vuelta: reporte                               | 201                                                                                              |
| PostgreSQL detenido: reporte, `/health`, `/status`     | 503, 503, 200. Log: `status pass failed`, `database unreachable`, `database health check failed` |
| API reiniciada con PostgreSQL detenido: `/status`      | 503 con `cache-control: no-store`                                                                |
| PostgreSQL de vuelta                                   | `/health` 200, `/status` 200, reporte 201                                                        |

No se midió cuánto tarda la API en recuperarse tras cada fallo, y no se probó contra producción.
