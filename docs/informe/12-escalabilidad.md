# 12. Escalabilidad

Esta sección resume el análisis de [escalabilidad](../escalabilidad.md) (#36, E14): qué pieza cede primero, qué componentes tienen estado y qué haría el equipo ante más carga. El detalle y cada cuenta están allí. No hay usuarios reales, así que la única medición es la prueba de carga de k6 de [carga](../carga.md).

## Qué midió la prueba y qué no

La prueba simula una quincena: de 5 a 500 lecturas y de 1 a 50 reportes por segundo en 10 minutos, con un banco que acumula reportes. Es una corrida local de k6 contra la API en Docker, con 1 CPU y con 0,1 CPU. **No mide Render, ni la CDN de Vercel, ni Supabase, ni Upstash**: k6, la API y PostgreSQL comparten una máquina, y PostgreSQL corre en memoria ([lo que estos resultados no prueban](../carga.md#lo-que-estos-resultados-no-prueban)). Hay una sola corrida completa de cada tipo, del 2026-12-10, y una corrida previa falló por un freno de unos 6 s que nadie pudo atribuir ([carga](../carga.md#qué-se-observó)).

| Métrica                                   | 1 CPU                     | 0,1 CPU                        |
| ----------------------------------------- | ------------------------- | ------------------------------ |
| Lecturas: p95 / p99 / máximo              | 0,75 ms / 2,15 ms / 31 ms | 905 ms / 57 s / 60 s           |
| Reportes: p95 / p99 / máximo              | 1,81 ms / 3,69 ms / 26 ms | 60 s / 60 s / 60 s             |
| Peticiones fallidas (lecturas / reportes) | 0 % / 0 %                 | 0,99 % / 7,60 %                |
| `dropped_iterations`                      | 0                         | 11.609                         |
| CPU máxima de la API                      | 17,6 % de un núcleo       | 11 % de un núcleo (tope: 10 %) |
| Umbrales                                  | Todos pasan               | Fallan 5 de 6 grupos           |

Fuente: [carga, Resultados](../carga.md#resultados). Los 60 s son el tiempo máximo de espera de k6: la petición no obtuvo respuesta. [`carga.md`](../carga.md) toma 0,1 CPU como el plan gratuito de Render, pero `--cpus 0.1` limita el tiempo de CPU y no reproduce a Render. Una segunda corrida local con 1 CPU, el 2026-12-11, dio el mismo orden: la API usó como máximo 17,1 % de un núcleo y los umbrales pasaron ([carga, Métricas del panel](../carga.md#métricas-del-panel-44)).

## Cuellos de botella

El orden sigue la evidencia: primero lo que la prueba mostró, después lo que se calculó a partir de ella ([escalabilidad](../escalabilidad.md#cuellos-de-botella-en-orden)).

1. **La CPU de la API.** Con 0,1 CPU la API se saturó antes del pico: el sondeo de `/health` casi dejó de recibir respuesta cerca de las 405 lecturas y 41 reportes por segundo planeados. Con 1 CPU no se acercó a su límite. Es el único límite que la prueba mostró. No se sabe si pesan más las lecturas o los reportes, porque la prueba corre las dos rutas a la vez.
2. **La salida de red de las lecturas.** Una lectura pesa unos 15,6 KB, y diez minutos de la quincena sin CDN suman 2,6 GB de salida de la API, más de la mitad de los 5 GB de ancho de banda de Render que cuenta la [propuesta](../propuesta.md#8-plataformas-y-costos). La CDN de Vercel (D26) debería quitar ese tráfico de la API, pero la prueba apunta a la API directamente y no la midió.
3. **La cuota de comandos de Upstash.** Solo cuenta si se usa Redis, y según #178 producción no lo usa. Con un Redis local, una corrida de humo dejó 8,2 comandos por reporte. Es una extrapolación: nadie midió cómo cuenta Upstash.
4. **El pool de PostgreSQL y el tamaño.** Supabase admite 15 conexiones y 500 MB. En la corrida local hubo como máximo 1 conexión en uso. Eso no dice nada de Supabase. El borrado a los 30 días y la partición mensual no existen en `main`: dependen de #39, abierto.
5. **El worker.** Cada pasada lee una fila por cada reporte de los últimos 15 minutos y los cuenta en el mismo proceso que atiende las peticiones ([`status-reader.ts`](../../apps/api/src/status-reader.ts)). Es una lectura del código, no una medición.
6. **Turnstile.** Cada reporte espera hasta 3 s la respuesta de Cloudflare ([`turnstile.ts`](../../apps/api/src/turnstile.ts)). La prueba no ejerció esa llamada, y nadie probó Turnstile de punta a punta en producción ([seguridad](../seguridad.md#lo-que-no-cubre)).

[PENDIENTE: medir, contra un entorno propio, cuánta CPU da Render en realidad, cuántas lecturas absorbe la CDN (`x-vercel-cache`) y el uso del pool en Supabase. Las corre el equipo.] La lista completa está en [Lo que falta medir](../escalabilidad.md#lo-que-falta-medir).

## Componentes con estado y sin estado

Fuente: [escalabilidad](../escalabilidad.md#qué-tiene-estado-y-qué-no) y [datos](../datos.md#qué-tiene-estado), contrastadas con [`status-store.ts`](../../apps/api/src/status-store.ts).

| Componente            | ¿Tiene estado? | Qué guarda                                                                                                            | Qué implica al crecer                                                                                          |
| --------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| PostgreSQL (Supabase) | Sí             | La fuente de verdad: `banks` y `reports`, que crece con el uso.                                                       | Es una sola base, con 500 MB y 15 conexiones. El plan gratuito no la respalda ([respaldo](../respaldo.md)).    |
| API y worker (Render) | No de datos    | En memoria: la copia del estado, los contadores de límites y los contadores de métricas. Ninguna es fuente de verdad. | Se agregan instancias. Cada una trae su worker y su pool, y `DB_POOL_MAX` por instancia debe sumar 15 o menos. |
| Redis (Upstash)       | Temporal       | Los contadores de límites, con la vida de su ventana.                                                                 | Opcional y sin uso en producción (#178). Sin Redis, los límites son por instancia.                             |
| Frontend (Vercel)     | No             | Archivos estáticos (D3).                                                                                              | Escala con la CDN, sin ejecutar código.                                                                        |
| CDN de Vercel         | Temporal       | Una copia de `GET /status` de 10 s, y 10 s más mientras se renueva (D26).                                             | Mantiene las lecturas lejos de la API. Su límite es el ancho de banda de Vercel.                               |

Un reinicio de la API pierde la copia del estado, y el worker la recalcula desde PostgreSQL en su primera pasada. Las instancias coinciden, porque calculan desde la misma base con la misma regla, y como mucho difieren en una pasada de 30 s.

## Estrategia ante más carga

Es un análisis del equipo, no una decisión registrada: ningún paso está en [decisiones](../decisiones.md), salvo D21 como siguiente paso. Con 100 veces más tráfico, las cuentas de [escalabilidad](../escalabilidad.md#qué-cambia-con-100-veces-más-tráfico) agotan en minutos o menos los cupos mensuales de Render, Vercel y Turnstile. Esas cuentas parten del pico de la prueba, son estimaciones y no un pronóstico.

1. **Mantener la CDN y medirla.** Es lo único que separa a la API de las lecturas. Con 100 veces más, el plan Hobby de Vercel (100 GB, solo uso no comercial) también se queda corto.
2. **Más CPU para la API.** Es el primer límite medido. D5 descartó Render Starter ($7/mes) por costo, así que subir de plan saca el proyecto de $0.
3. **Más instancias, con la cuenta del pool.** `DB_POOL_MAX` por el número de instancias debe quedar en 15 o menos. Como producción no usa Redis, cada instancia contaría sus propios límites.
4. **Contar en SQL.** Que la pasada del worker devuelva un conteo por par y no una fila por reporte. No existe hoy.
5. **Retención y partición.** El borrado a los 30 días y la partición mensual mantendrían `reports` bajo los 500 MB. [PENDIENTE: dependen de #39, que no está en `main`.]
6. **El stream de Redis (D21).** Es el siguiente paso de escritura del análisis y no existe código. No corrige la CPU, y la prueba no mostró a PostgreSQL como límite. [PENDIENTE: #178 decidió quitar Redis, y el stream depende de él. El equipo debe decidir si sigue siendo el siguiente paso.]
