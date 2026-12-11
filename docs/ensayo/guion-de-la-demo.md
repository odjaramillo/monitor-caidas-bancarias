# Guion de la demo

Guion de la demo en vivo de la defensa final del 15 y 16 de diciembre de 2026 (#66). Cubre cuatro cosas: la quincena simulada con k6, el estado que cambia, el panel con los logs y un fallo simulado, y, sobre la versión desplegada, la cabecera `x-vercel-cache`, «Tu banco» y un reporte real (#161). Entra en la demo (de 5:00 a 10:00) y en el bloque de operación (de 10:00 a 15:00) de la [hoja de defensa](hoja-de-defensa.md#orden-y-quién-explica), que dice quién explica cada pieza. Los tiempos de abajo suman 8 minutos. [PENDIENTE: cronometrarlos en el ensayo; la presentación completa debe durar menos de 15 minutos, según el [README del ensayo](README.md#cómo-ensayar)]

## Qué corre dónde

| Parte                                                        | Dónde                                                                    | Por qué                                                                                                                                                                                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `x-vercel-cache`, «Tu banco», un reporte, el panel, los logs | Producción (Vercel, Render, Grafana Cloud)                               | La demo es en vivo sobre la versión desplegada (enunciado, sección 12)                                                                                                                                                             |
| La quincena simulada                                         | Pila local de [`tooling/k6/compose.yaml`](../../tooling/k6/compose.yaml) | El script de k6 se niega a apuntar a producción sin `CONFIRM_PRODUCTION`, y el equipo no confirma esa variable: la prueba escribiría reportes reales y gastaría cuota de Upstash ([carga](../carga.md#cuidar-la-cuota-de-upstash)) |
| El fallo simulado                                            | Imagen `mcb-api` con el `compose.yaml` de la raíz                        | Los fallos se simulan en local, nunca en producción ([simulación de fallos](simulacion-de-fallos.md#reglas))                                                                                                                       |

La pila de k6 usa los puertos 56432 y 56300, y la del fallo usa el 5432, el 6379 y el 3000: pueden correr a la vez (`compose.yaml` de k6).

**Lenguaje.** El sistema muestra reportes de usuarios, no el estado real de un banco (R4, [`api.md`](../api.md#el-texto-de-message-r4)). En voz alta di «con reportes» o «estado degradado según los reportes». La simulación de Redis, PostgreSQL y el worker sí es lenguaje técnico: son componentes de la pila.

## Antes de entrar

Además de la [lista de la hoja](hoja-de-defensa.md#antes-de-entrar-30-minutos-antes):

- [ ] La pila de k6 arriba, con los pasos 1 a 3 de [Cómo correrla](../carga.md#cómo-correrla). Comprueba que responde con los 100 pares:

  ```sh
  curl -s http://127.0.0.1:56300/status | jq '.pairs | length'   # 100
  ```

- [ ] La imagen de k6 descargada (`docker pull grafana/k6:2.4.0`), para que `docker run` no necesite red.
- [ ] La pila del fallo arriba, con los comandos y las variables `API`, `D1` a `D4` y `post` de [Antes de empezar](simulacion-de-fallos.md#antes-de-empezar), en la terminal B.
- [ ] Ninguna corrida de k6 antes de entrar. Los reportes de una corrida cuentan en la ventana de 15 minutos de la siguiente: si hubo una, repite los pasos 1 a 3 después de `docker compose -f tooling/k6/compose.yaml down -v`.
- [ ] Opcional: el seed del paso 2 de `carga.md`, justo antes de entrar. Deja un par en `muchos_reportes` y otro en `posibles_problemas` unos 10 minutos ([datos](../datos.md#datos-de-prueba-para-la-demo)). Sin él, los 100 pares parten en `normal`.
- [ ] Un navegador sin reportes recientes del par que vas a enviar. El límite es un reporte por dispositivo y par cada 15 minutos ([`api.md`](../api.md#límites)). Si ensayaste con ese navegador, espera 15 minutos o elige otro par.
- [ ] Pestañas: la pantalla de producción, el tablero de Grafana Cloud, los logs de Render y la página de estado de cada proveedor. [PENDIENTE: el repositorio guarda la de Better Stack y no las de Vercel, Render ni Supabase; una persona del equipo las agrega a las pestañas]
- [ ] El tablero de Grafana Cloud abierto el día anterior. Se probó el 2026-12-11 y no se comprobó que el job siga leyendo cuando termine la prueba de 14 días de su plan de pago ([observabilidad](../observabilidad.md#ver-la-api-desplegada)). [PENDIENTE: lo confirma una persona del equipo]

## Pasos

| Paso | Qué se hace                            | Dónde             | Tiempo |
| ---- | -------------------------------------- | ----------------- | ------ |
| 1    | `x-vercel-cache`: `MISS` y luego `HIT` | Producción        | 1:00   |
| 2    | Elegir un banco en «Tu banco»          | Producción        | 0:45   |
| 3    | Enviar un reporte real                 | Producción        | 0:45   |
| 4    | Lanzar k6 (perfil de humo)             | Local, terminal A | 0:45   |
| 5    | Ver cambiar el estado                  | Local, terminal B | 0:45   |
| 6    | Ver el reporte en la matriz            | Producción        | 0:45   |
| 7    | Mostrar el panel                       | Grafana Cloud     | 1:00   |
| 8    | Mostrar los logs                       | Render            | 0:45   |
| 9    | Simular un fallo                       | Local, terminal B | 1:30   |

Los pasos 1 a 3 caben en el bloque de 5:00 a 7:30 de la hoja, y los pasos 4 a 6 en el de 7:30 a 10:00. Los pasos 7 a 9 van dentro del bloque de 10:00 a 15:00, junto con el repositorio, el CI/CD y el resto que pide la hoja. El reporte del paso 3 va antes de la quincena porque la pantalla lo muestra hasta unos 50 s después (`GET /status` sale de la CDN, que guarda la respuesta 10 s y la renueva otros 10 s) y el panel lo lee con un intervalo de 1 minuto.

### Paso 1. `x-vercel-cache`

1. Abre [la pantalla de estado](https://monitor-caidas-bancarias.vercel.app) y las herramientas de desarrollador del navegador, en la pestaña de red.
2. Filtra por `status` y recarga. Abre la petición `/api/status` y busca `x-vercel-cache` en las cabeceras de la respuesta.
3. Recarga otra vez, antes de 10 s, y mira la cabecera de la segunda respuesta.

Se ve `MISS` y luego `HIT`. Dos peticiones seguidas a ese URL dieron eso el 2026-12-09 y el 2026-12-10 ([arquitectura](../arquitectura.md#infraestructura-como-código)). Si la primera ya da `HIT` o `STALE`, la copia estaba viva: espera 20 s sin recargar y repite. Los tres valores posibles son `HIT`, `STALE` y `MISS` ([datos](../datos.md#la-caché-del-estado-la-cdn-de-vercel)).

Qué decir: «La pantalla pide `/api/status`. Vercel lo reescribe hacia `GET /status` de la API y guarda la respuesta 10 s. `MISS` llegó a Render y `HIT` salió de la CDN, así que un pico de lecturas no llega a la API. Lo que cuesta: el estado puede llegar con hasta unos 50 s de atraso (D26)».

[PENDIENTE: repetir la comprobación el día de la defensa; la última es del 2026-12-10]

### Paso 2. «Tu banco»

1. En el bloque «Tu banco», toca «Elige un banco» y elige uno.
2. Muestra los dos lados, entrada y salida, cada uno con su nivel y cuántos bancos tienen reportes.
3. Señala que el banco queda en `?banco=` y que el enlace abre el mismo banco en otro teléfono ([README](../../README.md#qué-hace-el-mvp)).

Qué decir: «La persona elige su banco y ve los pagos que le llegan y los que salen, con el nivel de cada uno. El nivel cuenta reportes de los últimos 15 minutos; no dice que un banco funcione o no».

### Paso 3. Un reporte real

1. En «Tu banco», toca «Reportar este par», o abre [el formulario](https://monitor-caidas-bancarias.vercel.app/reportar).
2. Responde las tres preguntas (banco de origen, banco de destino y qué pasó) y toca «Enviar reporte».
3. La pantalla dice «Gracias, recibimos tu reporte.».

Qué decir: «El reporte no pide cuenta. La API lo valida, cuenta los límites (un reporte por dispositivo y par cada 15 minutos) y lo guarda en PostgreSQL. El worker lo cuenta en su pasada siguiente, cada 30 s». Si el profesor pide repetirlo, el mismo par da 429 y la pantalla dice «Ya recibimos un reporte tuyo. Intenta de nuevo en {time}.», con el tiempo de espera en lugar de `{time}`.

Riesgos:

- **Turnstile.** Nadie lo probó de punta a punta en producción. Si el formulario dice «No pudimos comprobar que el reporte viene de una persona. Recarga la página e intenta de nuevo.», recarga una vez. Si sigue, di que el código está y la API lo verifica si tiene `TURNSTILE_SECRET_KEY`, que falta activarlo en producción y probarlo ahí ([hoja de defensa](hoja-de-defensa.md#lo-que-no-se-presenta-como-hecho)), y pasa al paso 4. No insistas. [PENDIENTE: la prueba de Turnstile en producción, #27]
- **El reporte es real.** Queda en PostgreSQL y cuenta 15 minutos para su par. La purga a los 30 días no está en `main` (#39).

### Paso 4. Lanzar k6

Terminal A, desde la raíz del repositorio. Primero, el estado antes de la carga:

```sh
curl -s http://127.0.0.1:56300/status | jq -c '.pairs | group_by(.level) | map({(.[0].level): length}) | add'
```

Después, la quincena en su perfil de humo, de 30 s (el perfil completo dura 10 minutos y no cabe en la presentación):

```sh
docker run --rm --network host -v "$PWD/tooling/k6:/scripts:ro" -e PROFILE=smoke \
  grafana/k6:2.4.0 run --quiet /scripts/quincena.js
```

Qué decir: «Es la misma imagen de la API, con PostgreSQL y sin Redis, en mi máquina. k6 simula una quincena: sube las lecturas de `GET /status` y los reportes de `POST /reports` mientras un banco acumula reportes. En 10 minutos llegan a 500 lecturas y 50 reportes por segundo; el perfil de humo hace lo mismo en 30 s con picos de 50 y 5. El 99,5 % de los reportes nombra a Banesco como origen (`FAILED_BANK`)». Si preguntan por producción: «El script se niega a apuntar ahí sin una confirmación explícita que no damos».

Al terminar, k6 sale con código 0 si pasan los umbrales y con 99 si falla alguno, e imprime `status after the load: N pairs at muchos_reportes, M of them from banesco` ([carga](../carga.md#qué-simula)).

### Paso 5. Ver cambiar el estado

Terminal B, mientras k6 corre y unos segundos después. Cuenta los pares por nivel cada 5 s:

```sh
while true; do date +%T; curl -s http://127.0.0.1:56300/status | jq -c '.pairs | group_by(.level) | map({(.[0].level): length}) | add'; sleep 5; done
```

Cuando la cuenta de `muchos_reportes` deje de subir, detén el ciclo con Ctrl-C y muestra los textos que ve la pantalla:

```sh
curl -s http://127.0.0.1:56300/status | jq -r '.pairs[:3][] | "\(.level)  \(.message)"'
```

Se ve crecer `muchos_reportes`. La corrida de humo del 2026-12-10 terminó con 9 pares en ese nivel, todos con `banesco` de origen ([carga](../carga.md#resultados)). En esta pila el worker recalcula cada 5 s (`STATUS_INTERVAL_MS=5000`); en producción, cada 30 s.

Qué decir: «El worker cuenta los reportes de los últimos 15 minutos y le da un nivel a cada uno de los 100 pares: 5 o más es `muchos_reportes`. Los textos dicen cuántas personas reportan, no que un banco funcione o no».

La pantalla web no se apunta a esta pila. `compose.yaml` de k6 no define `CORS_ORIGIN`, y sin esa variable el navegador bloquea las llamadas desde otro dominio ([`api.md`](../api.md#cors)). Por eso la pantalla se muestra en producción (pasos 1 a 3 y 6) y la quincena, por terminal.

### Paso 6. El reporte en la matriz

Vuelve a la pantalla de producción, a unos 2 minutos del paso 3. En «Todos los pares», la matriz de 10 × 10 marca el par del reporte, y «Con reportes ahora» lo lista. Si no aparece, la pantalla pide el estado cada 30 s con la pestaña visible; espera la siguiente petición.

Si el estado tiene más de 2 minutos, la pantalla avisa «Estos datos pueden estar desactualizados.» y se ve en gris. Es el aviso de `main`. No digas «3 minutos» ni «naranja»: eso es #26 y no está integrado ([README](../../README.md#qué-hace-el-mvp)).

Qué decir: «Un reporte pone un par con reportes. Con más reportes en 15 minutos, el nivel sube». [PENDIENTE: el nivel exacto de un reporte depende de la línea base de producción (D20), que nadie comprobó con historial real; ver R1 en [requisitos](../requisitos.md)]

### Paso 7. El panel

Abre el tablero de Grafana Cloud sobre la API desplegada ([observabilidad](../observabilidad.md#ver-la-api-desplegada); su definición es [`api.json`](../../tooling/observabilidad/grafana/dashboards/api.json)). Muestra latencia p95, tasa de errores y atraso del worker, que tenían datos el 2026-12-11. Los reportes por minuto y los 429 nacen con la primera petición a `POST /reports`: después del paso 3 debería verse el reporte. [PENDIENTE: nadie vio esas series con datos en Grafana Cloud]

Qué decir: «La API expone `GET /metrics` y Grafana lo dibuja. Los aciertos de caché del panel son los de la copia en memoria del worker, no los de la CDN: la CDN no llega a la API y su cifra está en el panel de uso de Vercel» ([observabilidad](../observabilidad.md#qué-no-ve-la-api)).

El panel muestra la API desplegada, no la quincena local. [PENDIENTE: la captura del tablero con una corrida de k6 necesita apuntar `prometheus.yml` al puerto 56300 con el token de `METRICS_TOKEN`; está pendiente en [carga](../carga.md#lo-que-esta-corrida-no-mide)]

### Paso 8. Los logs

Panel de Render, servicio de la API, pestaña «Logs». Busca las líneas de la solicitud del paso 3: una línea JSON por evento, con el nivel, el método, la ruta y, al terminar, el código de respuesta (`statusCode`) y la duración (`responseTime`), con el mismo `reqId` en las dos ([simulación de fallos](simulacion-de-fallos.md#parte-1-mostrar-los-logs)).

Qué decir: «El logger de Fastify escribe una línea por evento. El nivel es numérico: 30 es `info` y 50 es `error`».

Sentry no tiene evidencia en el panel todavía. Si preguntan, di lo que dice la [simulación de fallos](simulacion-de-fallos.md#parte-1-mostrar-los-logs): el código envía los 5xx a Sentry si `SENTRY_DSN` está definida, y hoy esa evidencia falta. [PENDIENTE: cerrar #42 con el DSN real y un error provocado]

### Paso 9. Un fallo simulado

Terminal B, con la pila del fallo (la que tiene `mcb-api`). Es el [fallo 2](simulacion-de-fallos.md#fallo-2-cae-postgresql) de la simulación, la respuesta a «qué ocurre si la base deja de responder» (enunciado, sección 13):

```sh
docker compose stop postgres
sleep 7                               # una pasada del worker (cada 5 s) falla
post $D3 bnc                          # no se puede guardar
curl -s -w ' <- health %{http_code}\n' $API/health
curl -s -o /dev/null -w 'status -> %{http_code}\n' $API/status    # sirve el último estado
docker logs mcb-api 2>&1 | jq -R -r 'fromjson? | select(.level==50) | .msg' | sort | uniq -c
```

Se ve: `503` con `Database unavailable, try again in a few seconds` al reportar, `503` en `/health`, `200` en `/status`, y en el log `status pass failed`, `database unreachable`, `database health check failed` e `idle database connection failed`.

Qué decir: «La escritura prioriza la consistencia y la lectura, la disponibilidad. `POST /reports` no finge que guardó, y `GET /status` sirve el último estado calculado. `/health` sí consulta la base, así que un monitor marca la API como no disponible aunque `/status` responda».

Recupera el servicio: `docker compose start postgres`, y espera a que `docker compose ps` lo muestre `healthy`.

Si sobra tiempo, o si el profesor pide otro, el [fallo 1](simulacion-de-fallos.md#fallo-1-cae-redis-la-caché-de-los-límites) (Redis) y el [fallo 3](simulacion-de-fallos.md#fallo-3-cae-el-worker-o-el-contenedor) (el worker) usan la misma pila. En producción hoy Redis no se usa (#178), así que ese fallo solo se muestra en local. Los comandos que lo cortan solo detienen contenedores locales; nunca los corras contra los servicios de producción.

## Si algo externo falla

Sigue la hoja ([Si algo falla durante la demo](hoja-de-defensa.md#si-algo-falla-durante-la-demo)) y la [simulación de fallos](simulacion-de-fallos.md#fallo-4-la-api-de-render-duerme). Los pasos 4, 5 y 9 corren en local y no dependen de ningún servicio externo.

| Falla                                      | Qué se dice                                                                                                                                                                                                                                                                                           | Qué se hace                                                                                                                                                                                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render duerme o tarda                      | «El plan gratuito duerme el servicio tras 15 minutos sin tráfico y la primera petición tarda 50 s o más. Better Stack llama a `/health` cada 3 minutos para mantenerlo despierto (D5)»                                                                                                                | Sigue con la arquitectura y los pasos locales. La pantalla espera hasta 8 s y muestra «No pudimos cargar el estado. Intenta de nuevo.». Al despertar, `GET /status` responde 503 hasta la primera pasada del worker ([arquitectura](../arquitectura.md#si-algo-falla)) |
| Supabase no responde o está pausado        | «`POST /reports` responde 503 y `GET /status` sirve el último estado. La escritura prioriza la consistencia». Supabase pausa un proyecto gratuito tras 7 días de poca actividad; no esperamos una pausa, pero no está verificado ([respaldo](../respaldo.md#qué-ofrece-supabase-en-el-plan-gratuito)) | Salta el paso 3. Muestra lo mismo en local con el paso 9 y la página de estado del proveedor. Reactivar un proyecto pausado se hace desde su panel; cuánto tarda no está medido [PENDIENTE: lo mide quien tenga acceso a Supabase]                                     |
| Vercel no responde (pantalla o CDN)        | «La API sigue respondiendo; lo que falla es la entrega del frontend y de la copia en la CDN»                                                                                                                                                                                                          | Muestra la página de estado de Vercel y salta a los pasos 4, 5, 7, 8 y 9. Comprueba la API sin la CDN con `curl -s https://monitor-caidas-bancarias.onrender.com/health`                                                                                               |
| Grafana Cloud no abre o no tiene datos     | «El panel lee `GET /metrics`; esta captura es de una corrida local de 105 s, no de producción»                                                                                                                                                                                                        | Muestra [la captura del panel](../observabilidad-panel.png) y explica sus seis preguntas con la [tabla de observabilidad](../observabilidad.md)                                                                                                                        |
| Los logs de Render no cargan               | «Es el mismo logger y el mismo formato; lo muestro en local»                                                                                                                                                                                                                                          | Usa `docker logs mcb-api` con los comandos de la [simulación](simulacion-de-fallos.md#parte-1-mostrar-los-logs)                                                                                                                                                        |
| El reporte real falla (403, 429 o 503)     | El mensaje de la pantalla, tal cual, y qué significa: 403 es el CAPTCHA, 429 el límite y 503 la base                                                                                                                                                                                                  | No reintentes en ciclo. Envía el reporte a la pila local con `post $D4 mercantil` (201) y repítelo para mostrar el 429                                                                                                                                                 |
| Docker o k6 no arrancan, o un umbral falla | «Estos son los resultados que medimos el 2026-12-10». Con 1 CPU pasan todos los umbrales; con 0,1 CPU fallan 5 de 6 grupos                                                                                                                                                                            | Muestra la tabla de [Resultados](../carga.md#resultados). Si falla `dropped_iterations`, repite con la máquina en calma antes de culpar a la API ([carga](../carga.md#qué-se-observó))                                                                                 |
| Sin red en el lugar                        | Que no hay demo en vivo sobre la versión desplegada                                                                                                                                                                                                                                                   | Los pasos 4, 5 y 9 siguen. El resto necesita red: ver el video, abajo                                                                                                                                                                                                  |

### El video

El enunciado dice, en la sección 12 (p. 7):

> La demostración debe realizarse en vivo sobre la versión desplegada. Un video grabado solo podrá utilizarse como contingencia cuando haya sido autorizado o cuando exista una incidencia externa verificable.

La hoja de defensa lo resume así: «Un video solo se usa si el profesor lo autoriza». El enunciado nombra dos condiciones, y la hoja solo una. Hasta que el profesor diga otra cosa, el equipo pide la autorización antes de usar un video y muestra la incidencia (la página de estado del proveedor) si la hay.

[PENDIENTE: el repositorio no tiene un video de la demo; si el equipo decide grabarlo, lo graba una persona del equipo y el profesor decide si se usa]

## Lo que no se dice como hecho

El estado completo está en la [hoja de defensa](hoja-de-defensa.md#lo-que-no-se-presenta-como-hecho). Para esta demo:

- Turnstile no se probó en producción (#27).
- Los totales por hora y la purga a los 30 días no están en `main` (#39).
- El aviso de estado viejo es de 2 minutos y gris; #26 pide 3 minutos y naranja y no está integrado.
- Redis es opcional y no se usa en producción (#178). [PENDIENTE: nadie lo comprobó en Render; di «los límites cuentan en la memoria de la API»]
- La quincena simulada no mide Render ni la CDN ([carga](../carga.md#lo-que-estos-resultados-no-prueban)).

## Prueba completa contra producción

[PENDIENTE: prueba completa contra producción, la hace una persona del equipo sin agotar las cuotas]

Cubre los pasos 1 a 3 y 6 a 8. Los pasos 4, 5 y 9 son locales y no gastan cuota. k6 no entra en esa prueba. Las cuotas que cuidar, con las cifras de [escalabilidad](../escalabilidad.md#cómo-leer-las-cifras) y de [carga](../carga.md#cuidar-la-cuota-de-upstash):

| Servicio             | Cuota                      | Qué la gasta                                                                                                                            |
| -------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Upstash              | 500.000 comandos al mes    | Cada reporte con `REDIS_URL` (8,2 comandos medidos en un Redis local). Una corrida completa de k6 costaría de 35.000 a 138.000 comandos |
| Supabase             | 500 MB y 15 conexiones     | Los reportes y el pool de la API (`DB_POOL_MAX`)                                                                                        |
| Render               | 5 GB de ancho de banda     | Las lecturas que no pasan por la CDN: una pesa unos 15,6 KB, y diez minutos de quincena sin CDN suman 2,6 GB                            |
| Vercel               | 100 GB (plan Hobby)        | El ancho de banda de la CDN                                                                                                             |
| Cloudflare Turnstile | 1 millón de verificaciones | Cada reporte con las claves puestas                                                                                                     |

Dos límites de la propia API también cuentan: un reporte por dispositivo y par cada 15 minutos, y 60 reportes por IP cada 15 minutos ([`api.md`](../api.md#límites)). Un grupo que reporta desde la misma red comparte la IP. Los límites de los planes no se comprobaron de nuevo con cada proveedor [PENDIENTE].
