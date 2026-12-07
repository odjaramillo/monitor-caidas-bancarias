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

| Componente | ¿Tiene estado? | Qué pasa si se reinicia o se pierde                                                              |
| ---------- | -------------- | ------------------------------------------------------------------------------------------------ |
| PostgreSQL | Sí             | Es la fuente de verdad. Supabase lo respalda; el plan de recuperación es #40                     |
| Redis      | Temporal       | Caché del estado (#37) y contadores de límites (#30). Todo se puede reconstruir desde PostgreSQL |
| API/worker | No             | Se reinicia sin perder nada: lo que necesita lo lee de PostgreSQL o de Redis                     |
| Frontend   | No             | Son archivos estáticos                                                                           |

## Redis: la caché del estado

La API usa Redis solo si `REDIS_URL` está definida (#37). Sin esa variable, el estado vive en la
memoria del proceso, como antes. Los contadores de los límites (#30) usan otras llaves, que se
describen más abajo.

| Qué           | Valor                                                                |
| ------------- | -------------------------------------------------------------------- |
| Llave         | `status`, una sola                                                   |
| Valor         | El último estado completo, como JSON: la respuesta de `GET /status`  |
| Tamaño        | Unos pocos KB: los 100 pares con su nivel, sus reportes y su mensaje |
| Vida          | 30 segundos (`SET` con `EX 30`)                                      |
| Quién escribe | El worker, en cada pasada                                            |
| Quién lee     | `GET /status`                                                        |

**Qué se guarda.** Una sola llave, porque la pantalla pide los 100 pares juntos y el worker los
calcula juntos. El valor es el estado ya calculado, no los reportes: PostgreSQL sigue siendo la
fuente de verdad.

**Por qué 30 segundos.**

- El worker recalcula cada 30 s (`STATUS_INTERVAL_MS`). Con 30 s de vida, un worker detenido no
  deja en la caché un estado más viejo que un intervalo.
- El frontend avisa si el estado tiene más de 3 minutos (#26), así que ese aviso no depende de la
  caché.
- Entre el vencimiento y la siguiente escritura puede haber un instante sin llave. En ese hueco, la
  API responde con la copia en memoria del proceso.

**Cómo se invalida.**

- El worker sobrescribe la llave en cada pasada.
- Si el worker se detiene, el tiempo de vida la borra.
- Nada más la borra.
- Todo se puede reconstruir desde PostgreSQL: si la llave se pierde, la siguiente pasada la crea de
  nuevo.

No hace falta invalidar a mano.

**Si Redis falla.** Una lectura que falla o no encuentra la llave se responde con la copia en
memoria, y el error se registra. Una escritura que falla también se registra, y el worker sigue con
la siguiente pasada. La API arranca aunque Redis no responda.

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
- La API espera como máximo 500 ms a Redis. Si no responde, deja pasar el reporte y lo registra.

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
