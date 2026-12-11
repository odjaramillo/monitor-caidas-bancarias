# Datos

Qué guarda cada tabla de PostgreSQL y qué componente tiene estado. PostgreSQL es la fuente de
verdad ([arquitectura](arquitectura.md)); el esquema sale de las migraciones en
[`apps/api/migrations`](../apps/api/migrations) (D18).

## Tablas

### `banks`

Los bancos del MVP. Es una lista cerrada: la misma de [`api.md`](api.md), con los mismos `id`.

| Columna | Tipo   | Qué guarda                                       |
| ------- | ------ | ------------------------------------------------ |
| `id`    | `text` | Identificador fijo en minúsculas, como `banesco` |
| `name`  | `text` | Nombre que ve la persona, como `Banesco`         |

La migración que crea la tabla también carga los 10 bancos. Agregar un banco es una migración nueva.

### `reports`

Un reporte por cada persona que avisa que un pago falló. Es lo único que crece con el uso.

| Columna       | Tipo          | Qué guarda                                                                      |
| ------------- | ------------- | ------------------------------------------------------------------------------- |
| `id`          | `bigint`      | Número que asigna PostgreSQL (`generated always as identity`)                   |
| `origin`      | `text`        | Banco de origen. Llave foránea a `banks`                                        |
| `destination` | `text`        | Banco de destino. Llave foránea a `banks`. Puede ser el mismo banco de `origin` |
| `type`        | `text`        | Tipo de falla: `no_sale`, `sale_no_llega`, `error_app` o `punto_de_venta`       |
| `created_at`  | `timestamptz` | Hora en que llegó el reporte, con zona horaria. La pone PostgreSQL con `now()`  |

- Las llaves foráneas y el `check` de `type` hacen que la base rechace un banco o un tipo que no
  existe, aunque la API tenga un error.
- El índice `reports_created_at_idx` sirve para la consulta que más se repite: el worker (#6, #21)
  cuenta los reportes de los últimos 15 minutos en cada pasada.

## Qué tiene estado

| Componente | ¿Tiene estado? | Qué pasa si se reinicia o se pierde                                                                                         |
| ---------- | -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | Sí             | Es la fuente de verdad. El plan gratuito de Supabase no la respalda: el equipo saca los respaldos ([respaldo](respaldo.md)) |
| Redis      | Temporal       | Contadores de límites (#30). Si se pierden, vuelven a empezar; no hay nada que reconstruir                                  |
| API/worker | No             | Se reinicia sin perder nada: el worker recalcula el estado desde PostgreSQL                                                 |
| Frontend   | No             | Son archivos estáticos                                                                                                      |

## Respaldo y recuperación

**Qué respalda Supabase.** En el plan gratuito, nada de forma automática: no hay respaldo diario ni
recuperación a un momento (Point-in-Time Recovery). Los dos son de los planes pagos. Supabase pausa un
proyecto gratuito tras 7 días de poca actividad, sin borrar los datos, y se puede reactivar hasta 1
año después. Fuentes y detalle en [respaldo](respaldo.md#qué-ofrece-supabase-en-el-plan-gratuito).

**Qué hace el equipo.** Saca un respaldo de `banks`, `reports` y `pgmigrations` con `pg_dump` y lo
guarda fuera de Supabase. El procedimiento para sacarlo y restaurarlo, y el ensayo en la base local, están
en [respaldo](respaldo.md).

**Qué se pierde si se pierde la base.** Los reportes que llegaron después del último respaldo. `banks`
también la crea la migración, y el estado lo recalcula el worker desde `reports`.

**Si cae Redis.**

- Lo único que se pierde son los contadores de límites (#30). Nada de PostgreSQL depende de ellos.
- No se reconstruyen desde PostgreSQL, ni hace falta: PostgreSQL no guarda la IP ni el dispositivo. Los
  contadores vuelven a empezar con los reportes nuevos. Lo peor que pasa es que alguien reporte una vez
  más de lo permitido en esa ventana.
- Mientras Redis no responde, la API cuenta los límites en su memoria, con un máximo por IP más bajo
  (D27). Al volver Redis, esas cuentas no pasan a Redis.
- El estado de `GET /status` no depende de Redis: el worker lo recalcula desde PostgreSQL cada 30 s, en
  memoria (D26).

## La caché del estado: la CDN de Vercel

El estado se cachea en la CDN de Vercel, no en Redis (D26). La pantalla pide `/api/status` a su
mismo origen, y Vercel lo reescribe hacia `GET /status` de la API en Render
([`apps/web/vercel.json`](../apps/web/vercel.json)). La API responde con una cabecera que deja a la
CDN guardar la respuesta.

| Qué           | Valor                                                                           |
| ------------- | ------------------------------------------------------------------------------- |
| Qué se guarda | La respuesta completa de `GET /status`: los 100 pares con su nivel y su mensaje |
| Dónde         | La CDN de Vercel, en cada región que recibe visitas                             |
| Cabecera      | `Cache-Control: public, max-age=0, s-maxage=10, stale-while-revalidate=10`      |
| Vida          | 10 s fresca, y 10 s más servida vieja mientras la CDN pide la nueva             |
| Quién la pide | La pantalla de estado, cada vez que abre o reintenta                            |
| Qué no guarda | El `503` del arranque: lleva `Cache-Control: no-store`                          |

**Qué gano.** En una quincena, miles de personas abren la pantalla a la vez. Con la caché, la API
en Render recibe una petición cada 10 s por región de la CDN, sin importar cuántas personas miren.
El plan gratuito de Render (512 MB, una instancia) deja de ser el cuello de botella de las lecturas.

**Qué pago.** El estado que se ve puede tener hasta unos 50 s: 30 s del intervalo del worker, 10 s
de la CDN y 10 s de `stale-while-revalidate`. El nivel cuenta los reportes de 15 minutos (D19), así
que 50 s no cambian la lectura. El aviso de estado viejo (#26) tiene que usar un umbral mayor que
esos 50 s.

**Cómo se invalida.** No se invalida a mano. La copia vence a los 10 s, y la siguiente petición trae
el estado nuevo. Todo se puede reconstruir desde PostgreSQL.

**Por qué no Redis (D26).** Hasta el 2026-12-09, el worker guardaba el estado en memoria y también
en Redis, y `GET /status` lo leía de Redis (#37). Esa copia no protegía nada:

- `GET /status` nunca consulta PostgreSQL. El worker hace 3 consultas por pasada, cada 30 s, haya
  el tráfico que haya. La base ya estaba protegida por el worker, no por Redis.
- Cada instancia de la API corre su propio worker y calcula el mismo estado desde PostgreSQL. Una
  instancia nueva no necesita leer la copia de otra.
- Cada lectura de Redis sumaba un viaje por la red hasta Upstash y un comando de la cuota gratuita
  (500.000 al mes) para obtener lo que ya estaba en memoria.

La memoria del proceso es la copia del estado, y la CDN es la caché que absorbe el pico.

**Cómo se mide.** La cabecera `x-vercel-cache` de cada respuesta dice `HIT`, `STALE` o `MISS`.
La prueba de carga de k6 (#45) cuenta las respuestas `HIT` y las peticiones que llegan a Render.

## Redis: los contadores de límites

Con `REDIS_URL` definida, la API cuenta en Redis los reportes de cada IP y de cada dispositivo (#30).
Así todas las instancias comparten los contadores. Sin esa variable, cada proceso cuenta en su
memoria. Las reglas del límite están en [`api.md`](api.md#límites).

| Qué           | Valor                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------- |
| Prefijo       | `ratelimit:` en todas las llaves                                                              |
| Llave de IP   | `ratelimit:ip:<ip>`                                                                           |
| Llave de par  | `ratelimit:device:<id>:<origin>:<destination>`, con el `X-Device-Id` y los `id` de los bancos |
| Valor         | Un contador entero: cuántos reportes se aceptaron en la ventana                               |
| Vida          | Igual a la ventana: `RATE_LIMIT_IP_WINDOW_SECONDS` o `RATE_LIMIT_DEVICE_WINDOW_SECONDS`       |
| Quién escribe | `POST /reports`, antes de guardar el reporte                                                  |
| Quién lee     | `POST /reports`; no hay otro lector                                                           |

**Cómo funciona.**

- Son contadores de ventana fija. El primer reporte de una llave la crea y le pone la vida de la
  ventana. Los siguientes suman 1 sin cambiar esa vida.
- Un solo script Lua de Redis hace los tres pasos: sumar, poner la vida en el primer reporte y leer
  cuánto falta. Es atómico, así que una caída entre sumar y poner la vida no deja una llave sin
  vencimiento.
- Cuando un reporte no se guarda, la API devuelve su unidad: resta 1 sin bajar de 0, y borra la
  llave si llega a 0.
- La API espera como máximo 500 ms a Redis. Si no responde, cuenta el reporte en su memoria, con
  un límite por IP más bajo (`RATE_LIMIT_FALLBACK_IP_MAX`), y registra el fallo (#38, D27). Esas
  cuentas no pasan a Redis cuando vuelve: Redis sigue con lo que tenía.

**Cómo se invalida.**

- Cada llave vence sola al terminar su ventana.
- Nadie borra llaves a mano.
- Todo es reconstruible: una llave perdida solo vuelve a abrir una ventana. La persona podría
  reportar una vez más de lo permitido, y no se pierde ningún dato.

**Qué datos guarda.** La IP y el `X-Device-Id` solo existen dentro de las llaves de Redis, mientras
dura la ventana (15 minutos por defecto). PostgreSQL no guarda ninguno de los dos, y el reporte no
lleva la IP ni el dispositivo.

## Cómo aplicar el esquema

Desde la raíz del repositorio, con la base de `compose.yaml` arriba y `DATABASE_URL` en `.env`:

```sh
pnpm --filter api migrate up                              # crea las tablas y carga los bancos
docker compose exec postgres psql -U mcb -d mcb -c '\d reports'
```

`pnpm test` aplica las migraciones antes de las pruebas, y `src/schema.test.ts` comprueba los
bancos, las llaves foráneas, el `check` de `type` y el índice.

Las pruebas usan `DATABASE_URL` si está exportada y, si no, la base de `compose.yaml`. Como migran
la base y escriben en ella, se niegan a correr si la URL no es local, con la misma regla que el
comando de la demo (abajo). Si exportaste la URL de Supabase, quítala con `unset DATABASE_URL`.

## Datos de prueba para la demo

Sin usuarios reales, todos los pares están en "normal". Este comando deja un par en cada nivel (#12):

```sh
pnpm --filter api seed:demo
```

| Par                          | Reportes en los últimos 15 minutos | Nivel esperado       |
| ---------------------------- | ---------------------------------- | -------------------- |
| Banesco → Mercantil          | 12                                 | `muchos_reportes`    |
| Banco de Venezuela → Banesco | 2                                  | `posibles_problemas` |
| Mercantil → BBVA Provincial  | 0 (y 3 de hace más de 15 minutos)  | `normal`             |

- Las fechas son relativas a la hora en que corre el comando: los reportes recientes tienen de 1 a 5
  minutos. Los niveles duran unos 10 minutos, así que conviene correrlo justo antes de la demo.
- Reemplaza los reportes de esos tres pares y no toca los demás. Correrlo dos veces da lo mismo.
- Lee `DATABASE_URL`. Si el host no es `localhost`, `127.0.0.1` ni `[::1]`, o si la URL trae un
  parámetro `host` o `hostaddr` (`pg` se conecta a ese host y no al de antes de la ruta), pide
  escribir el nombre del host para continuar; cualquier otra respuesta cancela sin escribir nada. Si
  la URL no se puede leer, se niega sin mostrarla, porque puede traer la contraseña.
- Los números asumen los umbrales fijos de #6, que rigen mientras el par tenga menos de 3 días de
  historial a esa hora (una base nueva, como la de la demo; la línea base por hora es #33). Si
  cambian, se ajusta `DEMO_PAIRS` en `apps/api/src/demo-seed.ts`.

Fuera de este esquema, para el Corte 2: totales por hora y borrado de los reportes crudos a los 30
días (#39).
