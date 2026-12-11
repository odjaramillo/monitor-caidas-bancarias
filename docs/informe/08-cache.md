# 8. Caché

El sistema tiene una caché: la CDN de Vercel guarda la respuesta de `GET /status` (D26). Redis ya no cachea
nada. Esta sección resume [datos](../datos.md#la-caché-del-estado-la-cdn-de-vercel) y la decisión D26
([decisiones](../decisiones.md)), y los contrasta con el código.

## Qué se cachea y dónde

La pantalla de estado pide `/api/status` a su mismo origen. Vercel lo reescribe hacia `GET /status` de la
API en Render ([`apps/web/vercel.json`](../../apps/web/vercel.json)). La API responde con una cabecera
que deja a la CDN guardar la respuesta (`STATUS_CACHE_CONTROL` en
[`app.ts`](../../apps/api/src/app.ts)).

| Capa              | Qué guarda                                      | Cuánto vive                                                 |
| ----------------- | ----------------------------------------------- | ----------------------------------------------------------- |
| Memoria de la API | El último estado calculado, el de los 100 pares | El worker lo reemplaza cada 30 s                            |
| CDN de Vercel     | La respuesta completa de `GET /status`          | 10 s fresca y 10 s más servida vieja (ver abajo)            |
| Navegador         | Nada: `max-age=0` obliga a preguntar a la CDN   | La pantalla pide cada 30 s mientras la pestaña está visible |

- La memoria de la API es un `StatusStore` en memoria
  ([`status-store.ts`](../../apps/api/src/status-store.ts)). No es una caché que se consulte aparte: es
  el único lugar donde está el estado, y el worker lo recalcula desde PostgreSQL.
- El `503` del arranque, antes de que termine la primera pasada del worker, lleva `Cache-Control: no-store`.
  Una CDN no guarda el aviso de que el estado aún no existe.
- `POST /reports` no pasa por el rewrite. El navegador lo envía directo a la API, para que la API vea la IP de
  la persona y los límites por IP sigan sirviendo (D26, [arquitectura](../arquitectura.md#los-tres-flujos)).
  Por eso no se cachea ningún reporte.
- La pantalla pide el estado cada 30 s mientras la pestaña está visible, y una pestaña oculta no pide nada
  ([`status.ts`](../../apps/web/src/lib/status.ts), `REFRESH_MS`).

## TTL e invalidación

`Cache-Control: public, max-age=0, s-maxage=10, stale-while-revalidate=10`.

| Directiva                   | Efecto                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `public`                    | Una caché compartida, como la CDN, puede guardar la respuesta                          |
| `max-age=0`                 | El navegador no reutiliza la respuesta sin preguntar a la CDN                          |
| `s-maxage=10`               | La CDN la sirve fresca 10 s                                                            |
| `stale-while-revalidate=10` | Pasados los 10 s, la CDN la sirve vieja hasta 10 s más mientras pide la nueva a la API |

**Invalidación.** No hay. La copia vence sola a los 10 s y la siguiente petición trae el estado nuevo. El
repositorio no tiene código ni paso del CI que purgue la CDN, y nada lo necesita: todo se reconstruye desde
PostgreSQL. La API tiene un contrato sobre esta cabecera en [api](../api.md#get-status).

## Por qué se quitó la copia en Redis

Hasta el 2026-12-09, el worker guardaba el estado en memoria y también en Redis, y `GET /status` lo leía de
Redis (#37). D26 registra por qué esa copia no protegía nada:

- `GET /status` nunca consulta PostgreSQL. El worker hace 3 consultas por pasada, cada 30 s, haya el tráfico
  que haya. La base ya estaba protegida por el worker.
- Cada instancia de la API corre su propio worker y calcula el mismo estado desde PostgreSQL, así que una
  instancia nueva no necesita leer la copia de otra.
- Cada lectura de Redis sumaba un viaje por la red hasta Upstash y un comando de la cuota gratuita (500.000 al
  mes) para obtener lo que ya estaba en memoria.

D26 también descartó dos alternativas: cachear en el navegador con `max-age`, que no reduce la carga en un pico
de personas distintas, y pasar `POST /reports` por el rewrite, que haría que la API viera la IP de Vercel. El
comentario de [`status-store.ts`](../../apps/api/src/status-store.ts) deja constancia de que el almacén en
Redis se quitó del código.

## Qué se gana

- **Carga.** Con la CDN, la API en Render recibe una petición cada 10 s por región de la CDN, sin importar
  cuántas personas miren (D26). Es el diseño y su razón; en producción nadie midió la proporción de aciertos
  (ver "Cómo se mide").
- **Salida de red.** Una lectura pesa unos 15,6 KB. Sin CDN, la salida de la API es lo que gasta el cupo de
  5 GB de Render; con la CDN, esa salida pasa a Vercel, con 100 GB en el plan Hobby (cálculo en
  [escalabilidad](../escalabilidad.md), sin contar la compresión).
- **Dependencias.** El estado ya no depende de Redis ni de un viaje a Upstash para responder.

## Qué se paga

- **Frescura.** El estado visible puede tener hasta unos 50 s: 30 s del intervalo del worker, 10 s de la CDN y
  10 s de `stale-while-revalidate` (D26). El nivel cuenta los reportes de 15 minutos (D19), y D26 considera que
  50 s no cambian la lectura. La pantalla pide cada 30 s, así que lo que muestra puede ser todavía más viejo
  que lo que tiene la CDN.
- **Estado viejo visible.** El aviso de estado viejo (#26, #165) usa un umbral de 3 minutos, mayor que esos 50 s
  ([`freshness.ts`](../../apps/web/src/lib/freshness.ts), [datos](../datos.md#la-caché-del-estado-la-cdn-de-vercel)).
- **Sin métrica de la CDN.** Los aciertos de la CDN no llegan a la API, así que ninguna métrica de `/metrics` los
  cuenta ([observabilidad](../observabilidad.md#qué-no-ve-la-api)).
- **Límite del plan.** Vercel Hobby es solo para uso no comercial, y con 100 veces más tráfico sus 100 GB
  también se quedan cortos ([escalabilidad](../escalabilidad.md)).
- **Un rewrite que mantener.** Vercel solo lee `vercel.json` desde `apps/web`, el _Root Directory_ del
  proyecto ([arquitectura](../arquitectura.md#infraestructura-como-código)).

## Cómo se mide

- **La cabecera `x-vercel-cache`.** Cada respuesta de `/api/status` dice `HIT`, `STALE` o `MISS`
  ([datos](../datos.md#la-caché-del-estado-la-cdn-de-vercel)).
- **Lo observado.** El 2026-12-09 y el 2026-12-10, dos peticiones seguidas a `/api/status` en producción dieron
  `x-vercel-cache: MISS` y luego `HIT` ([requisitos](../requisitos.md), E9;
  [arquitectura](../arquitectura.md#infraestructura-como-código)). Eso prueba que el rewrite responde y que la
  CDN guarda la respuesta. No dice qué proporción de lecturas absorbe.
- **Lo que no mide.** La prueba de carga de k6 apunta a la API directamente y no mide la CDN
  ([carga](../carga.md), [escalabilidad](../escalabilidad.md)). La métrica `mcb_status_cache_lookups_total`
  cuenta la copia en memoria del worker, casi siempre 100 %, y sirve para ver reinicios, no la CDN.
- [PENDIENTE: la proporción de `HIT`, `STALE` y `MISS` en producción, y las peticiones que llegan a Render.
  Salen de la cabecera `x-vercel-cache` y del panel de uso de Vercel, que este repositorio no integra
  ([observabilidad](../observabilidad.md#qué-no-ve-la-api)). Lo hace una persona con acceso a Vercel.]
- [PENDIENTE: la comprobación del rewrite en una vista previa de Vercel y la variable `PUBLIC_STATUS_URL` en
  Preview (#157, abierto). Lo hace una persona en Vercel.]

## Redis: solo los límites

Redis no guarda estado de la pantalla ni de los reportes. Su único uso es contar los límites de `POST /reports`
entre instancias (#30):

- Con `REDIS_URL` definida, la API cuenta ahí los reportes de cada IP y de cada dispositivo, con la vida de la
  ventana (15 minutos por defecto). Sin ella, cada proceso cuenta en su memoria
  ([datos](../datos.md#redis-los-contadores-de-límites), [`start.ts`](../../apps/api/src/start.ts)).
- **Es opcional y no se usa en producción.** Según el issue #178, `REDIS_URL` no está definida en Render, así que
  los límites cuentan en la memoria de la API. [PENDIENTE: confirmar en el panel de Render que la variable no
  existe. Lo confirma quien tiene acceso al servicio; ver [escalabilidad](../escalabilidad.md).]
- Sin Redis, cada instancia cuenta por su lado: el límite por IP de todo el sistema se multiplica por las
  instancias. Con una sola instancia, que es el plan gratuito de Render (D5), no hay diferencia.
- Si Redis estuviera definido y no respondiera, la API espera hasta 500 ms y cuenta en memoria con un máximo por
  IP más bajo, `RATE_LIMIT_FALLBACK_IP_MAX`, 10 por defecto (D27).
- Quitar Redis y Upstash del proyecto está decidido y registrado en el issue #178, que sigue abierto. El código,
  `compose.yaml` y el CI todavía lo incluyen, así que hoy el sistema **no** lo ha quitado.

Fuentes: [datos](../datos.md), [decisiones](../decisiones.md) (D5, D19, D21, D26, D27),
[observabilidad](../observabilidad.md), [escalabilidad](../escalabilidad.md) y
[`apps/web/vercel.json`](../../apps/web/vercel.json).
