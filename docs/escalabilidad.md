# Escalabilidad: qué cede primero y cómo crecer

El pico de tráfico llega justo cuando un banco acumula reportes de fallas ([propuesta](propuesta.md), sección 1). Este documento dice qué pieza cede primero, qué cambia con 100 veces más tráfico y cuál es el siguiente paso para crecer (#36, E14). Se apoya en la prueba de carga de [`carga.md`](carga.md), la única medición que existe: todavía no hay usuarios reales.

## Cómo leer las cifras

- **Medida.** Sale de una fila de [`carga.md`](carga.md#resultados). El texto dice de cuál.
- **Cálculo.** Una cuenta sobre una cifra medida o sobre un límite escrito en el código o en la documentación. La cuenta se muestra.
- **Estimación.** Un cálculo que supone algo que nadie midió, por ejemplo que el costo crece en línea recta. El texto dice qué supone.
- **No medida.** Nadie la midió. Lleva la marca [PENDIENTE].

La prueba es una corrida local con 1 CPU y otra con 0,1 CPU, del 2026-12-10, con el commit `e720754`. Hay una sola corrida de cada tipo, y una corrida previa falló por un freno de unos 6 s que nadie pudo atribuir ([carga.md](carga.md#qué-se-observó)). La prueba no mide Render, ni la CDN de Vercel, ni Supabase, ni Upstash, y PostgreSQL corre en memoria ([lo que estos resultados no prueban](carga.md#lo-que-estos-resultados-no-prueban)).

Los límites de los planes (500 MB y 15 conexiones de Supabase, 500.000 comandos de Upstash, 5 GB de Render, 100 GB de Vercel y 1 millón de verificaciones de Turnstile) salen de la [propuesta](propuesta.md#8-plataformas-y-costos) y de `apps/api/src/config.ts`. No se comprobaron de nuevo con cada proveedor [PENDIENTE].

## Resumen

1. **Cede primero la CPU de la API.** Con 1 CPU usó 17,6 % de un núcleo a 500 lecturas y 50 reportes por segundo. Con 0,1 CPU, que `carga.md` toma como el plan gratuito de Render, fallaron 5 de 6 grupos de umbrales.
2. **Sigue la salida de red de las lecturas.** Diez minutos de la quincena, sin CDN, sacan 2,6 GB de la API, más de la mitad de los 5 GB de Render. La CDN ([D26](decisiones.md)) debería quitar ese tráfico de la API, pero la prueba no la midió.
3. **Después vienen límites que la prueba no midió en su plataforma real.** La cuota de Upstash, el pool de PostgreSQL y el trabajo del worker salen de cuentas sobre lo medido. Turnstile no se ejerció.
4. **Con 100 veces más tráfico, los cupos mensuales se agotan en minutos o menos** (cuentas en [Qué cambia con 100 veces más tráfico](#qué-cambia-con-100-veces-más-tráfico)), y el costo de $0 (D5) deja de ser posible.
5. **El stream de Redis ([D21](decisiones.md)) es el siguiente paso de escritura.** No corrige el primer cuello, que es la CPU, y la prueba no mostró a PostgreSQL como límite. Sigue siendo un paso futuro, no una corrección pendiente.

## Qué midió la prueba

Corrida completa de 10 minutos, de 5 a 500 lecturas y de 1 a 50 reportes por segundo. Fuente: [`carga.md`, Resultados](carga.md#resultados).

| Métrica                                   | 1 CPU                     | 0,1 CPU                          |
| ----------------------------------------- | ------------------------- | -------------------------------- |
| Carga de la máquina al arrancar (1 min)   | 3,25                      | 4,41                             |
| Lecturas: p95 / p99 / máximo              | 0,75 ms / 2,15 ms / 31 ms | 905 ms / 57 s / 60 s             |
| Reportes: p95 / p99 / máximo              | 1,81 ms / 3,69 ms / 26 ms | 60 s / 60 s / 60 s               |
| Reportes enviados / creados (201)         | 16.769 / 16.414           | 12.998 / 11.782                  |
| Peticiones fallidas (lecturas / reportes) | 0 % / 0 %                 | 0,99 % / 7,60 %                  |
| `dropped_iterations`                      | 0                         | 11.609                           |
| CPU máxima de la API                      | 17,6 % de un núcleo       | 11 % de un núcleo (tope: 10 %)   |
| Memoria máxima de la API                  | 132 MiB de 512            | 208 MiB de 512                   |
| Datos recibidos                           | 2,6 GB                    | 2,5 GB                           |
| Umbrales                                  | todos pasan (código 0)    | fallan 5 de 6 grupos (código 99) |

Los 60 s son el tiempo máximo de espera de k6: la petición no obtuvo respuesta.

## Cuellos de botella, en orden

El orden sigue la evidencia. Primero va lo que la prueba mostró fallar o acercarse a su límite. Después, lo que se calculó a partir de lo medido. Al final, lo que solo se lee en el código. Este orden cambia el de la [propuesta](propuesta.md#7-fallos-y-escalabilidad) (CPU, pool, Upstash, ancho de banda): la salida de red sube porque la prueba midió 2,6 GB en diez minutos, y el pool baja porque nadie lo midió. Los puntos 4 y 5 no tienen una medida en su plataforma real, así que su orden relativo es una lectura del código y no un resultado.

### 1. La CPU de la API

- **Medida.** Con 1 CPU, a 500 lecturas y 50 reportes por segundo, la API usó como máximo 17,6 % de un núcleo, y todos los umbrales pasaron. Con 0,1 CPU la CPU llegó a su tope, las lecturas tuvieron p95 de 905 ms y los reportes, de 60 s, y fallaron 5 de 6 grupos de umbrales.
- **Efecto en los reportes.** Con el mismo plan de carga se crearon 11.782 reportes contra 16.414 (cálculo: 28 % menos). `dropped_iterations` fue 11.609: k6 no pudo enviar esas peticiones.
- **Dónde empieza a ceder.** El sondeo de `/health` tuvo picos de 0,7 a 2,2 s desde el minuto 2. El perfil planea unas 76 lecturas y 8 reportes por segundo a los 120 s (cálculo sobre el perfil `full`). Cerca del segundo 400, con unas 405 lecturas y 41 reportes por segundo planeados, el sondeo casi dejó de recibir respuesta. Con la carga en cero, la API volvió a responder. Los datos ubican el límite de una instancia con 0,1 CPU entre esos dos ritmos, y una corrida no permite afinarlo más.
- **No medido** [PENDIENTE]. Cuál de las dos rutas pesa más en la saturación: la prueba corre las dos a la vez. Cuánta CPU da Render de verdad: `--cpus 0.1` limita el tiempo de CPU, pero no reproduce a Render.

### 2. La salida de red de las lecturas

- **Medida.** Una lectura pesa unos 15,6 KB (2,6 GB entre 166.349 lecturas). Diez minutos de la quincena, sin CDN, suman 2,6 GB de salida de la API.
- **Cálculo.** 5 GB entre 15,6 KB son unas 320.000 lecturas: dos corridas completas (332.698 lecturas) pasarían el cupo mensual de Render de la propuesta.
- **Con la CDN.** La API recibe una petición cada 10 s por región, sin importar cuánta gente mire ([D26](decisiones.md), [datos](datos.md#la-caché-del-estado-la-cdn-de-vercel)). La salida pasa a Vercel, que tiene 100 GB en el plan Hobby: unos 6,4 millones de lecturas de 15,6 KB, que a 500 por segundo duran unas 3,6 horas (cálculo, sin contar la compresión de la CDN).
- **No medido** [PENDIENTE]. Cuántas lecturas absorbe la CDN en producción (`x-vercel-cache`: `HIT`, `STALE`, `MISS`) y si la respuesta viaja comprimida. La prueba apunta a la API directamente.

### 3. La cuota de comandos de Upstash

- **Hoy producción no usa Redis.** Según el issue #178, `REDIS_URL` no está definida en Render: los límites cuentan en la memoria de la API y no gastan comandos de Upstash. [PENDIENTE] Nadie lo comprobó en Render desde este repositorio. Las cuentas de abajo valen si se activa Redis.
- **Medida, en un Redis local.** Una corrida de humo de 96 reportes dejó 788 comandos: 8,2 por reporte en total, o 2,1 si solo se cuenta cada `EVAL` ([carga.md](carga.md#cuidar-la-cuota-de-upstash)).
- **Cálculo.** La corrida completa (16.769 reportes) costaría entre unos 35.000 comandos (7 % de los 500.000 del mes) y unos 138.000 (28 %). `carga.md` da el mismo rango y avisa que es una extrapolación: no se midió cómo cuenta Upstash [PENDIENTE].
- **Qué pasa al agotarse.** Si Redis rechaza los comandos, la API cuenta los límites en su memoria, con un máximo por IP más bajo, y sigue aceptando reportes ([D27](decisiones.md)). Cómo responde Upstash al pasar la cuota no se comprobó [PENDIENTE].

### 4. PostgreSQL: el pool de conexiones y el tamaño

- **Medida, en local.** Un reporte tardó p95 de 1,81 ms con 1 CPU, sobre PostgreSQL en memoria y con el pool por defecto de 10 conexiones ([D17](decisiones.md)). Eso no dice nada de Supabase.
- **Cálculo.** Cada reporte es un `INSERT` que ocupa una conexión (`apps/api/src/reports-repository.ts`). Las conexiones ocupadas son los reportes por segundo por el tiempo de cada uno. A 50 por segundo y 1,81 ms son unas 0,09. A 5.000 por segundo serían unas 9, de las 10 del pool por defecto y de las 15 que admite Supabase. Es una estimación: usa el p95 del reporte entero y no el tiempo del `INSERT` contra Supabase, que nadie midió [PENDIENTE]. El worker usa el mismo pool.
- **Tamaño.** El plan de Supabase da 500 MB, y `reports` es lo único que crece con el uso ([datos](datos.md#reports)). Hoy hay una sola migración, sin partición ni borrado: el borrado a los 30 días y la partición mensual de la propuesta siguen pendientes (#39). El tamaño de una fila no se midió [PENDIENTE].
- **Uso del pool.** `carga.md` registra su cifra en [Métricas del panel](carga.md#métricas-del-panel-44). En la corrida local del 2026-12-11 (1 CPU, PostgreSQL en memoria) hubo como máximo 1 conexión en uso y 4 abiertas, ninguna esperando, con un tope de 10. Eso no dice nada de Supabase.

### 5. El worker lee todos los reportes de la ventana

- **Código.** Cada pasada hace 3 consultas (`apps/api/src/status-reader.ts`): los bancos, una fila por cada reporte de los últimos 15 minutos, y el historial por hora de los últimos 14 días en una consulta agrupada. Después cuenta las filas en JavaScript, en el mismo proceso que atiende las peticiones (`apps/api/src/levels.ts`, [D1](decisiones.md)).
- **Medida, de forma indirecta.** En la corrida de 1 CPU el worker pasaba cada 5 s (el compose lo fija así; el valor por defecto es 30 s). Al final, la ventana tenía unas 16.414 filas, porque la corrida dura menos de 15 minutos. El máximo de las lecturas fue 31 ms y la memoria, 132 MiB.
- **Estimación.** Las filas por pasada crecen en línea recta con los reportes de 15 minutos. Con 100 veces más serían unos 1,6 millones (16.414 por 100) cada 30 s.
- **No ejercido ni medido** [PENDIENTE]. La consulta de 14 días: los reportes de la prueba tienen minutos de antigüedad y esa consulta termina una hora antes de ahora. La duración y la memoria de una pasada: `/metrics` cuenta pasadas y edad del estado, no su duración.

### 6. La verificación de Turnstile

- **Código.** Con `TURNSTILE_SECRET_KEY`, cada `POST /reports` espera una llamada HTTPS a Cloudflare, hasta 3 s, antes de los límites (`apps/api/src/turnstile.ts`, [api](api.md)). El compose de k6 no define esa clave, así que la prueba no ejerció esa llamada.
- **Cálculo.** Turnstile da 1 millón de verificaciones al mes. Una corrida completa son 16.769 (1,7 %).
- **No medido** [PENDIENTE]. La latencia de Cloudflare. Si no responde, el reporte pasa con el límite por IP más bajo y se registra el error ([D29](decisiones.md)).

## Qué tiene estado y qué no

La fuente es [datos](datos.md#qué-tiene-estado) y [arquitectura](arquitectura.md#dónde-vive-el-estado), contrastadas con el código.

| Componente            | ¿Tiene estado? | Qué guarda                                                                                                                                  | Si se pierde                                                                                                         | Qué implica al crecer                                                                                          |
| --------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| PostgreSQL (Supabase) | Sí             | La fuente de verdad: `banks` (10 filas) y `reports`, que crece con el uso                                                                   | Se pierde la historia. El plan gratuito no la respalda: el equipo saca los respaldos ([respaldo](respaldo.md))       | Es una sola base con 500 MB y 15 conexiones. Crece con un plan mayor o con menos escrituras (retención, lotes) |
| API y worker (Render) | No de datos    | Tres cosas en memoria: la copia del estado, los contadores de límites de respaldo y los contadores de métricas. Ninguna es fuente de verdad | Un reinicio las pierde. La copia del estado se recalcula en la primera pasada, y hasta entonces `GET /status` da 503 | Se agregan instancias. Cada una trae su worker y su pool, y `DB_POOL_MAX` por instancia debe sumar 15 o menos  |
| Redis (Upstash)       | Temporal       | Los contadores de límites de `POST /reports`, con la vida de su ventana (15 minutos). Sin stream, nada más                                  | Los contadores vuelven a empezar. No hay nada que reconstruir ([datos](datos.md#redis-los-contadores-de-límites))    | Lo limita la cuota de comandos. Con un stream dejaría de ser temporal (ver más abajo)                          |
| Frontend (Vercel)     | No             | Archivos estáticos ([D3](decisiones.md))                                                                                                    | Se vuelven a publicar desde el repositorio                                                                           | Escala con la CDN, sin ejecutar código                                                                         |
| CDN de Vercel         | Temporal       | Una copia de `GET /status` que vive 10 s, y 10 s más mientras se renueva ([D26](decisiones.md))                                             | Vence sola. La siguiente petición trae el estado nuevo                                                               | Es lo que mantiene las lecturas lejos de la API. Su límite es el ancho de banda de Vercel                      |
| Servicios externos    | Suyo           | Turnstile, Sentry y Better Stack guardan lo suyo. La API no depende de ellos para responder, salvo la espera de Turnstile en cada reporte   | La API sigue ([arquitectura](arquitectura.md#si-algo-falla))                                                         | Cada uno trae su cupo gratuito (propuesta, sección 8)                                                          |

Tres detalles del estado de la API:

- **La copia del estado** vive en una variable del proceso (`apps/api/src/status-store.ts`). Cada instancia calcula la suya desde PostgreSQL con la misma regla. Como mucho difieren en una pasada.
- **Los contadores de límites en memoria** solo cuentan sin `REDIS_URL` o mientras Redis no responde (D27). En producción `REDIS_URL` no está definida, según #178, así que hoy cuentan todos los límites. No se comparten entre instancias. Guardan hasta 20.000 llaves por instancia (`MAX_MEMORY_KEYS`): al llenarse, borran las más viejas y esas llaves pierden su límite. La corrida de 1 CPU contó en memoria y abrió unas 18.400 llaves (cálculo: 16.414 dispositivos distintos y hasta 2.000 IP), por debajo del tope.
- **Los contadores de métricas** viven en memoria y un reinicio los pone en cero ([observabilidad](observabilidad.md)).

## Qué cambia con 100 veces más tráfico

**La base de la cuenta.** No hay tráfico real, así que la base es el pico de la prueba: 500 lecturas y 50 reportes por segundo. Cien veces más son 50.000 lecturas y 5.000 reportes por segundo. La pantalla pide el estado cada 30 s mientras la pestaña está visible (`REFRESH_MS` en `apps/web/src/lib/status.ts`), así que 500 lecturas por segundo equivalen a unas 15.000 pestañas visibles (cálculo, sin contar cargas iniciales ni el botón de actualizar) y 100 veces más, a 1,5 millones. Es un ejercicio de cálculo y no un pronóstico.

**Lo que no cambia.**

- El frontend es estático y la CDN lo sirve sin ejecutar código ([D3](decisiones.md)).
- Las lecturas que llegan a la API no dependen del tráfico: una petición cada 10 s por región ([D26](decisiones.md)). Esto sale del diseño y la CDN no se midió [PENDIENTE].
- La API no guarda datos propios: se puede reiniciar o agregar otra instancia sin perder nada. Los límites se comparten entre instancias solo con `REDIS_URL`, que hoy no está definida en producción (#178).

**Lo que cede, con la cuenta.** Por segundo, a 50.000 lecturas y 5.000 reportes.

| Pieza                     | Cuenta                                  | Resultado                                                                       | Tipo                                                                         |
| ------------------------- | --------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| CPU de la API, sin CDN    | 17,6 % de un núcleo por 100             | Unos 17,6 núcleos para lecturas y reportes juntos                               | Estimación: supone costo en línea recta. No se separaron lecturas y reportes |
| Salida de la API, sin CDN | 50.000 lecturas por 15,6 KB             | Unos 780 MB/s. Los 5 GB de Render duran unos 6 s                                | Cálculo                                                                      |
| Salida de Vercel, con CDN | 50.000 lecturas por 15,6 KB             | Unos 780 MB/s. Los 100 GB duran unos 128 s, sin contar la compresión            | Cálculo                                                                      |
| Comandos de Upstash       | 5.000 reportes por 2,1 a 8,2 comandos   | De 10.500 a 41.000 comandos por segundo. Los 500.000 del mes duran de 12 a 48 s | Estimación: sale del conteo local, no de Upstash                             |
| Pool de PostgreSQL        | 5.000 reportes por 1,81 ms              | Unas 9 conexiones ocupadas, de 10 por defecto y 15 como máximo                  | Estimación: supone los tiempos de un PostgreSQL local                        |
| Worker                    | 16.414 filas por 100                    | Unos 1,6 millones de filas por pasada, contadas en el hilo de la API            | Estimación: supone costo en línea recta                                      |
| Turnstile                 | 5.000 verificaciones por segundo        | El millón del mes dura 200 s                                                    | Cálculo                                                                      |
| Límites en memoria        | 5.000 llaves de dispositivo por segundo | Las 20.000 llaves de una instancia se llenan en 4 s                             | Cálculo                                                                      |

Cuatro cupos mensuales (Render, Vercel, Upstash y Turnstile) se agotan en minutos o menos, y la CPU pide varios núcleos. A ese ritmo, el costo de $0 ([D5](decisiones.md)) y la instancia única de Render ([propuesta](propuesta.md#7-fallos-y-escalabilidad)) dejan de ser posibles.

**Qué se haría, en este orden.** Es un análisis, no una decisión: ninguno de estos pasos está registrado en [decisiones](decisiones.md), salvo D21 como siguiente paso.

1. **Mantener la CDN y medirla.** Es lo único que separa a la API de las lecturas. Medir los aciertos con `x-vercel-cache` ([datos](datos.md#la-caché-del-estado-la-cdn-de-vercel)). Con 100 veces más, el plan Hobby de Vercel (100 GB, solo uso no comercial) también se queda corto.
2. **Más CPU para la API.** Es el primer límite medido. D5 descartó Render Starter ($7/mes) por costo. Subir de plan saca el proyecto de $0.
3. **Más instancias, con la cuenta del pool.** Cada instancia corre su worker y su pool, así que `DB_POOL_MAX` por el número de instancias debe quedar en 15 o menos ([arquitectura](arquitectura.md#dónde-vive-el-estado)). Los límites solo se comparten con `REDIS_URL`.
4. **Contar en SQL.** Que la pasada del worker devuelva un conteo por par y no una fila por reporte. Hoy no existe. Quita el trabajo en JavaScript y el tráfico de filas entre la base y la API.
5. **Retención y partición.** El borrado a los 30 días y la partición mensual (#39) mantienen `reports` bajo los 500 MB.
6. **El stream de Redis**, cuando el pool sea el límite medido (siguiente sección).

## Siguiente paso: el stream de Redis (D21)

**Dónde estamos.** [D21](decisiones.md) dejó el stream fuera del MVP: `POST /reports` escribe en PostgreSQL y el stream pasa a este análisis como siguiente paso. Después, [D26](decisiones.md) quitó la copia del estado en Redis, y Redis quedó solo para los límites.

**Cómo funcionaría.** Es el diseño de la [propuesta](propuesta.md#4-arquitectura), y no existe código.

1. `POST /reports` valida el reporte, verifica Turnstile, cuenta los límites y agrega el reporte al stream de Redis, sin tocar PostgreSQL.
2. El worker lee el stream, guarda los reportes por lotes en PostgreSQL y confirma los que guardó.
3. Si Redis no responde, la API escribe directo en PostgreSQL, como hoy ([propuesta](propuesta.md#7-fallos-y-escalabilidad)).

**Qué gana.**

- **El pool.** Las conexiones ocupadas dependen de los lotes y no de cada reporte. A 5.000 reportes por segundo, un lote por segundo ocupa una conexión mientras dure su `INSERT`, y esa duración no se midió [PENDIENTE]. Hoy serían unas 9 ocupadas todo el tiempo (cálculo de arriba).
- **Una caída de PostgreSQL.** Hoy `POST /reports` responde 503 y el reporte no se guarda ([arquitectura](arquitectura.md#si-algo-falla)). Con el stream, los reportes seguirían entrando hasta que vuelva la base.

**Qué cuesta.**

- **El contrato.** El `201` pierde el `id` (D21). Hoy `apps/api/src/reports.ts` exige `id` y `createdAt` en la respuesta, y [api](api.md) los documenta.
- **Duplicados.** Si el worker falla a mitad de un lote, puede guardar reportes dos veces (D21). Evitarlo pide una llave de idempotencia por reporte, que `reports` no tiene hoy. Un diseño posible es guardar el identificador de la entrada del stream con una restricción única, y eso es una migración.
- **Redis deja de ser temporal.** Los reportes aún no guardados solo existirían allí, y esos datos sí harían falta. Cómo persiste y respalda Upstash esos datos no se verificó [PENDIENTE].
- **La cuota.** Cada reporte ya hace hasta dos viajes a Redis por los límites (`apps/api/src/rate-limit-hook.ts`). El stream suma por lo menos un comando por reporte. Estimación: 2,1 + 1 = 3,1 comandos por reporte, que dan unos 161.000 reportes al mes con los 500.000 gratuitos, o 8,2 + 1 = 9,2 y unos 54.000 si Upstash cuenta los comandos internos. A 100 veces más hace falta un plan de Upstash que no es gratuito. Su precio no se verificó [PENDIENTE].
- **Redis en el CI.** D21 lo cuenta como costo.
- **Un estado más viejo.** El estado cuenta lo que ya está en PostgreSQL, así que un reporte espera además al lote. Hoy el estado visible tiene hasta unos 50 s ([datos](datos.md#la-caché-del-estado-la-cdn-de-vercel)).

**Qué no resuelve.** La CPU de la API: la validación, Turnstile y los límites siguen corriendo en la API antes del stream. Tampoco la salida de las lecturas, ni que el worker lea la ventana de 15 minutos, ni el límite de 500 MB.

**Cuándo adoptarlo.** La prueba no mostró a PostgreSQL como límite: mostró la CPU. Tampoco lo descartó, porque no midió Supabase ni el pool. Mientras no haya una medición, D21 sigue en pie. La señal que lo justificaría es que `mcb_db_pool_connections{state="waiting"}` suba de forma sostenida bajo carga ([observabilidad](observabilidad.md)), o que `POST /reports` responda 503 por falta de conexión. Los pasos 2 a 5 de arriba no cambian el contrato de la API ni suman datos a Redis, y atacan límites que sí se midieron o se calcularon.

## Lo que falta medir

Todo esto es [PENDIENTE]. Cada fila dice qué cifra dejaría de ser un cálculo.

| Qué                                                 | Qué confirma                             | Cómo se mediría                                                                                                                                             |
| --------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aciertos de la CDN y peticiones que llegan a Render | Punto 2 y las lecturas con 100 veces más | `x-vercel-cache` y el panel de uso de Vercel ([datos](datos.md#la-caché-del-estado-la-cdn-de-vercel), [observabilidad](observabilidad.md#qué-no-ve-la-api)) |
| La CPU real de Render                               | Punto 1                                  | Una corrida contra un entorno propio ([carga.md](carga.md#contra-un-entorno-remoto)). Esa corrida no existe                                                 |
| Lecturas y reportes por separado                    | Cuál pesa más en la saturación           | Correr los dos escenarios de k6 por separado. El script de `tooling/k6/quincena.js` los corre juntos                                                        |
| Uso del pool y tiempo del `INSERT` en Supabase      | Punto 4                                  | `mcb_db_pool_connections` y el histograma de latencia ([observabilidad](observabilidad.md))                                                                 |
| Duración y memoria de una pasada del worker         | Punto 5                                  | No hay una serie para eso en `/metrics`                                                                                                                     |
| Cómo cuenta Upstash los comandos                    | Punto 3                                  | Una corrida contra Upstash, una sola vez al mes ([carga.md](carga.md#cuidar-la-cuota-de-upstash))                                                           |
| La latencia de Cloudflare en cada reporte           | Punto 6                                  | No hay una serie para eso en `/metrics`                                                                                                                     |
| El tamaño en disco de un reporte                    | Los 500 MB y la retención                | El tamaño de la tabla `reports` después de una corrida local                                                                                                |
| Tráfico real                                        | La base de las cuentas de 100 veces más  | No hay usuarios reales                                                                                                                                      |

## Documentos relacionados

- [`carga.md`](carga.md): cómo correr la prueba y todos sus números.
- [`arquitectura.md`](arquitectura.md): los componentes, los flujos y qué pasa si algo falla.
- [`datos.md`](datos.md): las tablas, Redis y la caché de la CDN.
- [`observabilidad.md`](observabilidad.md): las series de `/metrics` y el panel.
- [`decisiones.md`](decisiones.md): D21 (stream de Redis) y D26 (caché en la CDN).
- [`propuesta.md`](propuesta.md): el diseño original y los límites de cada plan gratuito.
