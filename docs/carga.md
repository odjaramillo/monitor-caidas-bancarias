# Prueba de carga: la quincena simulada

Sin usuarios reales, esta prueba es la evidencia de escalabilidad del proyecto (R8, E14, #45). Un
script de [k6](https://k6.io) simula el día de pago: sube de 5 a 500 lecturas por segundo y de 1 a 50
reportes por segundo en 10 minutos, mientras un banco acumula reportes de fallas. Este documento
dice cómo correrlo, qué mide cada umbral y qué salió.

- **La prueba corre contra una pila local, no contra producción.** Escribe unos 17.000 reportes
  reales y, contra un Redis de verdad, gasta cuota de Upstash. El script se niega a correr contra
  los hosts de producción sin una confirmación explícita ([Cuidar la cuota](#cuidar-la-cuota-de-upstash)).
- **Los números de este documento son los que se observaron.** Cada corrida dice dónde y cuándo se
  hizo. Lo que no se midió aparece como pendiente.
- **Archivos.** El script es [`tooling/k6/quincena.js`](../tooling/k6/quincena.js), sus funciones
  puras están en [`support.js`](../tooling/k6/support.js) y la pila local en
  [`compose.yaml`](../tooling/k6/compose.yaml).

## Qué simula

Dos escenarios corren a la vez con el ejecutor `ramping-arrival-rate` de k6: mantiene el ritmo
aunque la API se demore, y cuenta como `dropped_iterations` lo que no pudo enviar.

| Escenario | Qué pide                      | Ritmo del perfil `full` (600 s)                                         |
| --------- | ----------------------------- | ----------------------------------------------------------------------- |
| `reads`   | `GET /status`                 | 5 por segundo durante 1 min, sube hasta 500 durante 7 min y sigue 2 min |
| `reports` | `POST /reports` (cuerpo JSON) | 1 por segundo durante 1 min, sube hasta 50 durante 7 min y sigue 2 min  |

El perfil `smoke` hace lo mismo en 30 segundos, con picos de 50 lecturas y 5 reportes por segundo.
Sirve para comprobar que el script y la pila funcionan.

- **Un banco con fallas.** El 99,5 % de los reportes tiene a `banesco` como origen
  (`FAILED_BANK`), con destino y tipo de falla al azar. El 0,5 % restante (`NOISE_SHARE`) se reparte
  entre los 100 pares. Al terminar, la pantalla debe marcar `muchos_reportes` los 10 pares con origen
  en ese banco y casi ninguno más. La aplicación nunca dice que un banco está caído (R4): la prueba
  solo hace que se acumulen reportes sobre uno.
- **Muchas personas distintas.** Cada reporte lleva un `X-Device-Id` nuevo (UUID v4) y una
  dirección de una reserva de 2.000 redes simuladas (`X-Forwarded-For`, `IP_POOL`). La API local lee
  la última dirección de esa cabecera, como lo hace detrás del proxy de Render
  (`TRUST_PROXY_HOPS=1`). Así los límites de [`api.md`](api.md#límites) quedan activos con sus
  valores reales: un reporte por dispositivo y par, y 60 por IP cada 15 minutos.
- **Los 429 son una respuesta esperada.** El 2 % de los reportes repite el último del mismo usuario
  virtual (`REPEAT_SHARE`), y la API responde 429 por dispositivo. Un 429 no cuenta como petición
  fallida. El resumen los cuenta aparte: `reports_limited_device` y `reports_limited_ip`.
- **Cada lectura se comprueba.** Debe responder `200` con los 100 pares.
- **Antes y después.** `setup()` pide `/health` y `/status`, y detiene la prueba si alguno no
  responde 200: una `BASE_URL` equivocada nunca parece un resultado. `teardown()` lee `/status` y
  verifica que el banco con fallas aparezca en `muchos_reportes`.
- **Turnstile.** Los reportes pueden pedir un token más adelante (#27). `api.md` todavía no fija
  dónde va. Con `TURNSTILE_TOKEN` el script lo manda en la cabecera `X-Turnstile-Token`, o en la que
  diga `TURNSTILE_HEADER`. Sin la variable no manda nada y la prueba no depende de él. Un token real
  sirve una sola vez: para 17.000 reportes usa la API local con una clave secreta de prueba de
  Cloudflare, que acepta cualquier token.

## Cuidar la cuota de Upstash

El plan gratuito de Upstash da 500.000 comandos al mes ([propuesta](propuesta.md)). Tres cosas
protegen esa cuota:

1. **La pila local no tiene Redis.** [`compose.yaml`](../tooling/k6/compose.yaml) arranca la API sin
   `REDIS_URL`, así que los límites cuentan en la memoria del proceso y la prueba no manda un solo
   comando a Upstash. `GET /status` nunca consulta Redis (D26).
2. **El script se niega a apuntar a producción.** Antes de la primera petición mira el host de
   `BASE_URL`, sin dejarse engañar por `http://localhost@host-de-produccion`. La API de
   producción y su CDN no se tocan sin pedirlo:

   | `BASE_URL`                                                                                      | Qué hace el script                                               |
   | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
   | `127.0.0.1`, `localhost`, `[::1]`, `host.docker.internal`                                       | Corre                                                            |
   | `*.onrender.com`, `*.vercel.app`, `*.betteruptime.com` o un host con `monitor-caidas-bancarias` | Se detiene, salvo `CONFIRM_PRODUCTION=I_ACCEPT_THE_UPSTASH_COST` |
   | Cualquier otro host                                                                             | Se detiene, salvo `CONFIRM_REMOTE_HOST=<ese host>`               |

   Salida observada contra la API de producción (sin enviar ninguna petición), con código de salida 107:

   ```text
   Error: Refusing to load test monitor-caidas-bancarias.onrender.com: it is production. The test
   writes real reports and spends the monthly quota of Upstash. Use the local stack of docs/carga.md.
   To run anyway, set CONFIRM_PRODUCTION=I_ACCEPT_THE_UPSTASH_COST.
   ```

3. **Se midió cuánto costaría.** Con el perfil `redis` de la pila local, una corrida de humo de
   96 reportes (`REPEAT_SHARE=0.1`) contra un Redis local, con `CONFIG RESETSTAT` antes, dejó este conteo:

   | Qué cuenta Redis                                                                                                               | Comandos | Por reporte |
   | ------------------------------------------------------------------------------------------------------------------------------ | -------- | ----------- |
   | `EVAL` (2 por reporte para consumir la IP y el dispositivo, y 1 por cada 429 por dispositivo para devolver la unidad de la IP) | 202      | 2,1         |
   | Comandos que ejecutan esos scripts por dentro (`INCR`, `PEXPIRE`, `PTTL`, `DECR`, `GET`)                                       | 586      | 6,1         |
   | Total                                                                                                                          | 788      | 8,2         |

   No se midió cómo los cuenta Upstash. Con cada una de las dos cuentas, la corrida completa de
   abajo (16.769 reportes) costaría entre unos 35.000 comandos (7 % de la cuota) si Upstash cuenta cada
   `EVAL` como uno, y unos 138.000 (28 %) si cuenta también los comandos internos. Es una
   extrapolación del conteo local, no una medición en Upstash. Si alguien corre esta prueba contra un
   entorno con Upstash, que sea una sola vez al mes.

## Cómo correrla

Hace falta Docker y `pnpm install`. Los comandos van desde la raíz del repositorio.

```sh
# 1. PostgreSQL de la prueba: base, usuario y clave "carga", en el puerto 56432
docker compose -f tooling/k6/compose.yaml up -d --wait postgres

# 2. Tablas y datos de demostración (apps/api/src/seed-demo.ts)
DATABASE_URL=postgresql://carga:carga@127.0.0.1:56432/carga pnpm --filter api migrate up
DATABASE_URL=postgresql://carga:carga@127.0.0.1:56432/carga pnpm --filter api seed:demo

# 3. La API, construida con apps/api/Dockerfile, en el puerto 56300
docker compose -f tooling/k6/compose.yaml up -d --build --wait api

# 4. La prueba. Humo de 30 s:
docker run --rm --network host -v "$PWD/tooling/k6:/scripts:ro" -e PROFILE=smoke \
  grafana/k6:2.4.0 run --quiet /scripts/quincena.js

#    La quincena completa, 10 minutos:
docker run --rm --network host -v "$PWD/tooling/k6:/scripts:ro" -e PROFILE=full \
  grafana/k6:2.4.0 run --quiet /scripts/quincena.js

# 5. Limpieza: borra los contenedores y los datos
docker compose -f tooling/k6/compose.yaml down -v
```

- **Cada corrida parte de una base limpia.** Repite los pasos 1 a 3 después de `down -v`. Los
  reportes de una corrida cuentan en la ventana de 15 minutos de la siguiente.
- **Los puertos y la base no chocan con los de desarrollo.** `compose.yaml` de la raíz usa 5432, y esta
  pila usa 56432 y 56300 (`K6_PG_PORT` y `K6_API_PORT`; si cambias el segundo, pasa `-e BASE_URL=...`).
  Una base y una clave distintas hacen que una migración o una semilla dirigida a otro PostgreSQL en
  ese puerto falle al entrar, en vez de escribir allí.
- **La API del compose.** `STATUS_INTERVAL_MS=5000` (el worker recalcula cada 5 s, no cada 30),
  `LOG_LEVEL=warn`, 512 MB de memoria y 1 CPU (`API_CPUS`). Render gratis da menos de un CPU: para
  acercarse, `API_CPUS=0.1 docker compose ... up -d --wait api`.
- **El código de salida.** k6 sale con 0 si pasan todos los umbrales y con 99 si alguno falla.
- **Una versión de k6 fija.** `grafana/k6:2.4.0`.

### Variables del script

| Variable                                    | Valor por defecto          | Para qué sirve                                                                        |
| ------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------- |
| `BASE_URL`                                  | `http://127.0.0.1:56300`   | La API que recibe la carga. Pasa por el guardia de arriba                             |
| `PROFILE`                                   | `full`                     | `full` (10 min, 500 y 50 por segundo) o `smoke` (30 s, 50 y 5 por segundo)            |
| `FAILED_BANK`                               | `banesco`                  | El banco que acumula los reportes. Un `id` de [`api.md`](api.md#bancos-del-mvp)       |
| `NOISE_SHARE`                               | `0.005`                    | La parte de los reportes que nombra cualquier banco como origen, de 0 a 1             |
| `IP_POOL`                                   | `2000`                     | Cuántas redes simuladas mandan reportes. Con 100, el límite de 60 por IP responde 429 |
| `REPEAT_SHARE`                              | `0.02`                     | La parte de los reportes que repite el último del mismo usuario virtual (429)         |
| `TURNSTILE_TOKEN`, `TURNSTILE_HEADER`       | vacío, `X-Turnstile-Token` | El token del CAPTCHA y la cabecera donde va. Sin token no se manda nada               |
| `CONFIRM_PRODUCTION`, `CONFIRM_REMOTE_HOST` | vacío                      | Las confirmaciones del guardia                                                        |

Otros ajustes del compose: `K6_REDIS_URL=redis://redis:6379` con `--profile redis` arranca un Redis
local y cuenta sus comandos con `docker compose ... exec redis redis-cli INFO commandstats`. Nunca
apuntes `K6_REDIS_URL` a Upstash.

## Qué mide cada umbral

Los umbrales se fijaron antes de medir y no se ajustaron a los resultados. Si uno falla, k6 termina
con código 99.

| Umbral                                                          | Qué significa                                                                                                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `http_req_duration{scenario:reads}`: p95 < 500 ms, p99 < 1,5 s  | El 95 % de las lecturas responde en menos de medio segundo. R7 pide que la pantalla muestre el estado en menos de 5 s en un teléfono con mala señal: el resto es de la red |
| `http_req_duration{scenario:reports}`: p95 < 1 s, p99 < 2 s     | Un reporte escribe en PostgreSQL. Menos de un segundo no se nota al tocar el botón                                                                                         |
| `http_req_failed{scenario:reads}` y `{scenario:reports}`: < 1 % | Respuesta distinta de la esperada (200 en lecturas, 201 o 429 en reportes) o conexión fallida. Un 429 no cuenta                                                            |
| `checks`: > 99 %                                                | Las comprobaciones del script: los 100 pares en cada lectura, un 201 o 429 en cada reporte y el banco con fallas al final                                                  |
| `dropped_iterations`: < 1                                       | k6 no dejó de enviar ninguna petición por falta de usuarios virtuales. Si no pasa, el ritmo real fue menor que el planeado y los números no son los de la carga pedida     |

## Resultados

Máquina de las corridas: una VM local de 10 núcleos y 23 GB, **sin CDN ni red entre medio**. k6, la
API (en Docker) y PostgreSQL corren en la misma máquina, compartida con otros trabajos. La carga
promedio del sistema (1 minuto) al arrancar cada corrida está en la tabla. Los números sirven para
comparar las dos configuraciones de la API entre sí y para ver cuánto pide la prueba. No dicen cómo
responde Render. Código del script: commit `e720754`. Fecha: 2026-12-10.

| Métrica                                   | Humo, 30 s, 1 CPU          | Completa, 10 min, 1 CPU    | Completa, 10 min, 0,1 CPU            |
| ----------------------------------------- | -------------------------- | -------------------------- | ------------------------------------ |
| Carga de la máquina al arrancar (1 min)   | no se registró             | 3,25                       | 4,41                                 |
| Lecturas enviadas                         | 892                        | 166.349                    | 158.513                              |
| Lecturas: p95 / p99 / máximo              | 0,87 ms / 1,27 ms / 9,6 ms | 0,75 ms / 2,15 ms / 31 ms  | 905 ms / 57 s / 60 s                 |
| Reportes enviados                         | 95                         | 16.769                     | 12.998                               |
| Reportes creados (201)                    | 93                         | 16.414                     | 11.782                               |
| Reportes con 429 por dispositivo / por IP | 2 / 0                      | 355 / 0                    | 227 / 0                              |
| Reportes: p95 / p99 / máximo              | 1,87 ms / 2,88 ms / 6,7 ms | 1,81 ms / 3,69 ms / 26 ms  | 60 s / 60 s / 60 s                   |
| Peticiones fallidas (lecturas / reportes) | 0 % / 0 %                  | 0 % / 0 %                  | 0,99 % / 7,60 %                      |
| `dropped_iterations`                      | 0                          | 0                          | 11.609                               |
| Datos recibidos                           | 12 MB                      | 2,6 GB                     | 2,5 GB                               |
| CPU máxima de la API (`docker stats`)     | no se midió                | 17,6 % de un núcleo        | 11 % de un núcleo (tope: 10 %)       |
| Memoria máxima de la API                  | no se midió                | 132 MiB de 512             | 208 MiB de 512                       |
| Pares en `muchos_reportes` al terminar    | 9, todos de `banesco`      | 10, todos de `banesco`     | 10, todos de `banesco`               |
| Umbrales                                  | todos pasan                | **todos pasan** (código 0) | **fallan 5 de 6 grupos** (código 99) |

Los 60 s de la última columna son el tiempo máximo de espera de k6: la petición no obtuvo respuesta.
En la columna de 0,1 CPU fallan `checks` (98,5 %), `dropped_iterations`, la latencia de lecturas y de
reportes y las peticiones fallidas de reportes. Pasan solo las peticiones fallidas de lecturas
(0,99 %, justo bajo el 1 %).

### Qué se observó

- **Con 1 CPU la API no se acercó a su límite.** A 500 lecturas y 50 reportes por segundo usó
  como máximo el 17,6 % de un núcleo y 132 MiB. Un sondeo aparte a `/health` cada 0,2 s, desde la
  máquina, tuvo p95 de 1,6 ms y máximo de 50 ms en 2.787 sondeos.
- **Con 0,1 CPU, que es lo que Render da gratis, la API se satura antes del pico.** La CPU llegó
  a su tope de 10 %. El sondeo a `/health` mostró picos de 0,7 a 2,2 s desde el minuto 2. Cerca del
  segundo 400 (ritmo planeado de unas 405 lecturas y 41 reportes por segundo) el sondeo casi dejó
  de recibir respuesta: cada uno esperó los 20 s de su límite, hasta que terminó la carga. Con la
  carga en cero, la API volvió a responder. La prueba no separa lecturas de reportes: no se sabe
  cuál de los dos pesa más en la saturación.
- **Una lectura pesa unos 15,6 KB.** 2,6 GB entre 166.349 lecturas. Diez minutos de la
  quincena sin CDN suman 2,6 GB de salida de la API, más de la mitad de los 5 GB de ancho de banda
  que la [propuesta](propuesta.md) cuenta para Render. La CDN de Vercel (D26) evita ese tráfico: la API
  recibe una lectura cada 10 s por región, no cada lectura de cada persona. Esta prueba apunta a la
  API directamente y **no mide la CDN**.
- **El 429 por IP no se ejerció con el reparto por defecto.** Con 2.000 redes, ninguna llegó a 60
  reportes. Con `IP_POOL=1` y `PROFILE=smoke`, una sola red envió 96 reportes: 60 se crearon y 36
  respondieron 429 por IP, el conteo exacto del límite.
- **Una corrida previa falló por un freno de unos 6 s que no se pudo atribuir.** Fue una corrida
  del mismo patrón de carga, con un script que repartía más ruido, con la carga de la máquina en 33
  al arrancar y en 13 al terminar. El umbral `dropped_iterations` falló (3.551 iteraciones
  descartadas) y el máximo de lecturas y reportes fue de 6,7 s. La CPU de la API no pasó del 21 % de
  un núcleo. Esa corrida no tenía un sondeo aparte, así que no se sabe si el freno estuvo en la API,
  en k6 o en la máquina. Repetida con la carga en 6,5 al arrancar y 3,0 al terminar, pasó sin
  descartar iteraciones y con un máximo de 24 ms. Por eso la tabla registra la carga de la máquina
  de cada corrida: si una corrida local falla en `dropped_iterations`, repítela con la máquina en
  calma antes de culpar a la API.

### Lo que estos resultados no prueban

- **No son Render ni la CDN.** Falta la red, el proxy de Render, su CPU real y sus 512 MB. `--cpus 0.1`
  limita el tiempo de CPU, pero no reproduce a Render.
- **Los límites cuentan en memoria**, no en Redis. Los comandos a Redis se midieron aparte
  ([Cuidar la cuota](#cuidar-la-cuota-de-upstash)); su latencia hacia Upstash no.
- **Pocas corridas.** Hay una de humo, una con 0,1 CPU y dos completas con 1 CPU (2026-12-10 y
  2026-12-11, esta última en [Métricas del panel](#métricas-del-panel-44)). No hay intervalo de confianza.
- **PostgreSQL está en memoria** (`tmpfs`) y no es Supabase.

## Métricas del panel (#44)

Una corrida local de la quincena completa (`PROFILE=full`), el 2026-12-11, de las 11:20:18 a las
11:30:18 UTC (07:20 a 07:30 en la máquina). La API y el script salen del commit `1b85b68` de `main`
(`tooling/k6` no cambia desde `adafa29`). La pila es la de [`compose.yaml`](../tooling/k6/compose.yaml)
con sus valores por defecto: 1 CPU (`API_CPUS`), 512 MB, `STATUS_INTERVAL_MS=5000` y PostgreSQL en
memoria. **No hubo Redis**: `REDIS_URL` iba vacío en el contenedor, así que la corrida no gastó
comandos de Upstash. La carga de la máquina al arrancar (1 minuto) era 2,20.

**Estos valores no son una captura del panel.** No se levantó Prometheus ni Grafana
([`observabilidad.md`](observabilidad.md)). Un script local pidió `GET /metrics` cada 5 s, el
intervalo de `prometheus.yml` (124 lecturas), y calculó con ellas lo que piden las consultas de
[`api.json`](../tooling/observabilidad/grafana/dashboards/api.json): `rate` como la diferencia entre
dos lecturas a 20 s de distancia, sin la extrapolación de Prometheus, y `histogram_quantile` con su
misma interpolación. Grafana elige su ventana según el zoom, así que sus curvas pueden mostrar picos
distintos. Ese script no está en el repositorio.

| Métrica del panel          | Valor en la corrida completa                                                                                                                                                                                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reportes por minuto        | Aceptados (201): 1.636 por minuto de promedio en los 10 minutos (16.417 en total). Máximo en una ventana de 20 s: 2.959 por minuto, unos 49 por segundo, a los 507 s. Subió de 57 por minuto en el minuto 1 a 2.946 en el minuto 9. Rechazados por límite (429): 353 en total y 78 por minuto como máximo              |
| Latencia p95               | Como máximo 5 ms en `GET /status` y en `POST /reports`. El panel dibujaría unos 4,75 ms, pero es un valor interpolado dentro del primer cubo del histograma (0 a 5 ms), no una medida: cayeron en ese cubo 166.351 de 166.352 lecturas y 16.757 de 16.770 reportes. El panel no distingue latencias por debajo de 5 ms |
| Tasa de errores            | 0 %: ninguna respuesta 5xx entre las 183.143 que la API contó                                                                                                                                                                                                                                                          |
| Tasa de 429                | 2,1 % de los `POST /reports` en toda la corrida (353 de 16.770), el mismo conteo que k6 llama `reports_limited_device`. Por ventana de 20 s, de 0,5 % a 3,7 % desde el minuto 2 y hasta 10 % en los dos primeros minutos, cuando llegan pocos reportes por ventana                                                     |
| Aciertos de caché          | 100 % (166.352 aciertos y ningún fallo). `GET /status` llegó a la API a 276 por segundo de promedio y 500 por segundo como máximo                                                                                                                                                                                      |
| Atraso del worker          | 120 pasadas correctas y 0 fallidas en 10 minutos, una cada 5 s como pide `STATUS_INTERVAL_MS`. La edad del estado, leída cada 5 s, fue de 1,0 a 2,8 s (ver abajo)                                                                                                                                                      |
| Uso del pool de conexiones | En uso (abiertas menos libres): 1 conexión como máximo. Abiertas: 4 como máximo, y 2 libres como mínimo. Esperando: 0 en todas las lecturas. Máximo del pool: 10 (`DB_POOL_MAX`)                                                                                                                                       |

- **La edad del estado no muestra su pico.** El worker renueva cada 5 s y la lectura también es cada
  5 s, así que cae casi siempre en la misma fase del ciclo. Entre dos lecturas seguidas, el estado
  guardado se separó de 4,1 a 5,9 s (se calculó con la misma métrica): la edad real llegó a unos 5 s
  antes de cada renovación. No se midió directamente. El pool y la edad son fotos cada 5 s: un pico
  más corto no aparece.
- **Los números de k6 coinciden con los de la API.** k6 mandó 166.350 lecturas y 16.770 reportes: 16.417
  respondieron 201 y 353, 429 por dispositivo (ninguno por IP). La API contó los mismos 16.417 y 353.
- **Desde el cliente.** k6 terminó con código 0: pasan los 6 grupos de umbrales y `dropped_iterations`
  fue 0. Lecturas p95 / p99 / máximo: 0,56 ms / 0,90 ms / 29 ms. Reportes: 1,21 ms / 2,09 ms / 31 ms.
  Al terminar, 10 pares en `muchos_reportes`, todos de `banesco`. La API usó como máximo el 17,1 % de
  un núcleo y 144 MiB (`docker stats` cada 10 s, 57 lecturas). Son números del mismo orden que los de
  la corrida completa con 1 CPU del 2026-12-10 ([Resultados](#resultados)).

### Cómo leer `/metrics` de esta pila

La imagen fija `NODE_ENV=production` y `compose.yaml` no define `METRICS_TOKEN`. Sin token, en
producción `/metrics` no existe ([`observabilidad.md`](observabilidad.md#quién-puede-leer-metrics)).
Para leerla sin editar el compose, arranca la API con `docker compose run` en lugar del paso 3 de
[Cómo correrla](#cómo-correrla). El token queda en el entorno del shell y nunca en un archivo:

```sh
export METRICS_TOKEN="$(openssl rand -hex 24)"
docker compose -f tooling/k6/compose.yaml build api
docker compose -f tooling/k6/compose.yaml run -d --no-deps --service-ports \
  --name mcb-carga-api-1 -e METRICS_TOKEN api

# Una lectura (sin la cabecera responde 401):
curl -s -H "Authorization: Bearer $METRICS_TOKEN" http://127.0.0.1:56300/metrics

# Limpieza: `down -v` no borra este contenedor, así que se borra aparte
docker rm -f mcb-carga-api-1
docker compose -f tooling/k6/compose.yaml down -v
```

### Lo que esta corrida no mide

- **No es Render, ni la CDN, ni Grafana Cloud.** La API, k6 y PostgreSQL comparten la máquina, sin
  red ni proxy en medio. Grafana Cloud lee con otro intervalo, más largo que los 5 s de aquí.
  Los aciertos de la CDN de Vercel no llegan a la API ([`observabilidad.md`](observabilidad.md#qué-no-ve-la-api)).
- **Una sola corrida, con 1 CPU.** No hay una lectura de `/metrics` con 0,1 CPU, la configuración que
  se acerca a Render y que saturó la API en la tabla de [Resultados](#resultados).
- **El panel real.** [PENDIENTE] La captura del tablero de #44 con una corrida completa: hace falta
  apuntar `prometheus.yml` al puerto 56300 y darle el token por `credentials_file`.

## Contra un entorno remoto

Contra un staging propio, define `BASE_URL` y `CONFIRM_REMOTE_HOST` con su host. Tres cosas cambian:

- **La IP que ve la API es la de quien corre k6.** El proxy de Render agrega la dirección real al final
  de `X-Forwarded-For`, y la API lee esa. El límite de 60 reportes por IP corta casi todos con 429. La
  prueba mide ese camino, no una quincena.
- **Los límites cuentan en Redis.** Cada corrida completa gasta comandos de Upstash (arriba).
- **Los reportes quedan en la base de ese entorno.**

## Pruebas del script

`node --test tooling/k6/support.test.js` prueba el guardia de producción, los listados cerrados, el
UUID, la cabecera de Turnstile y las etapas. No corre dentro de `pnpm test` ni del CI: `tooling/k6` no
es un paquete del workspace, porque un `package.json` nuevo cambiaría `pnpm-lock.yaml`.
