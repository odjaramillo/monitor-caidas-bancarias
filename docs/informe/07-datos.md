# 7. Datos

El sistema guarda sus datos en PostgreSQL, en un proyecto gratuito de Supabase, en la región Oregon
([README](../../README.md)). PostgreSQL es la fuente de verdad: lo demás se recalcula desde ahí. Esta
sección resume [datos](../datos.md) y [respaldo](../respaldo.md) y los contrasta con el código de
[`apps/api`](../../apps/api).

## Base de datos elegida

- **Qué.** PostgreSQL administrado en Supabase (D4, que D21 reemplaza y mantiene en este punto). La razón registrada es
  que es administrado y gratuito ([propuesta](../propuesta.md#4-arquitectura), sección 4). El
  [README](../../README.md) lo describe como una base relacional administrada y gratuita para la fuente de
  verdad.
- **Cliente.** `pg` con un pool de 10 conexiones por defecto (`DB_POOL_MAX`, de 1 a 15, el límite de
  Supabase). Sus consultas sin nombre funcionan con el pooler de Supabase en modo transacción (D17).
- **Migraciones.** SQL plano con node-pg-migrate en [`apps/api/migrations`](../../apps/api/migrations);
  la herramienta registra en la tabla `pgmigrations` cuáles ya corrieron (D18,
  [README de migraciones](../../apps/api/migrations/README.md)).
- **Local.** [`compose.yaml`](../../compose.yaml) levanta PostgreSQL 17, la misma versión mayor que
  Supabase. `pnpm test` aplica las migraciones a esa base antes de las pruebas.

## Modelo de datos

Hay una sola migración,
[`1792595054448_create-banks-and-reports.sql`](../../apps/api/migrations/1792595054448_create-banks-and-reports.sql),
con dos tablas y un índice.

### `banks`

Los 10 bancos del MVP. Es una lista cerrada: la misma de [api](../api.md), con los mismos `id`. La
migración que crea la tabla también carga los bancos, así que agregar uno es una migración nueva.

| Columna | Tipo   | Qué guarda                                       |
| ------- | ------ | ------------------------------------------------ |
| `id`    | `text` | Identificador fijo en minúsculas, como `banesco` |
| `name`  | `text` | Nombre que ve la persona, como `Banesco`         |

### `reports`

Una fila por cada persona que avisa que un pago falló. Es lo único que crece con el uso.

| Columna       | Tipo          | Qué guarda                                                                      |
| ------------- | ------------- | ------------------------------------------------------------------------------- |
| `id`          | `bigint`      | Número que asigna PostgreSQL (`generated always as identity`)                   |
| `origin`      | `text`        | Banco de origen. Llave foránea a `banks`                                        |
| `destination` | `text`        | Banco de destino. Llave foránea a `banks`. Puede ser el mismo banco de `origin` |
| `type`        | `text`        | Tipo de falla: `no_sale`, `sale_no_llega`, `error_app` o `punto_de_venta`       |
| `created_at`  | `timestamptz` | Hora en que llegó el reporte. La pone PostgreSQL con `now()`                    |

- Las llaves foráneas y el `check` de `type` hacen que la base rechace un banco o un tipo que no existe,
  aunque la API tenga un error.
- El índice `reports_created_at_idx` sirve a la consulta que más se repite: el worker cuenta los reportes
  de los últimos 15 minutos en cada pasada.
- `src/schema.test.ts` comprueba los bancos, las llaves foráneas, el `check` y el índice
  ([datos](../datos.md#cómo-aplicar-el-esquema)).

**Qué no se guarda.** Ni la IP ni el `X-Device-Id`. `insertReport` escribe solo `origin`, `destination` y
`type` ([`reports-repository.ts`](../../apps/api/src/reports-repository.ts)), y el reporte no lleva
datos de la persona. El estado de cada par tampoco es una tabla: se calcula.

### Cómo se lee

- **Escribe** `POST /reports`, con un `insert` por reporte.
- **Lee el worker.** Cada 30 s (`DEFAULT_STATUS_INTERVAL_MS` en
  [`config.ts`](../../apps/api/src/config.ts)) hace 3 consultas, sean cuantos sean los pares
  ([`status-reader.ts`](../../apps/api/src/status-reader.ts)): los bancos, los reportes de los últimos
  15 minutos y el historial por hora de los últimos 14 días, agrupado por par. Cuenta en JavaScript y
  deja el resultado en memoria. La línea base por hora usa reportes crudos de `reports`
  ([`levels.ts`](../../apps/api/src/levels.ts), D20).
- **`GET /status` no consulta la base.** Responde con el último cálculo del worker
  ([api](../api.md#get-status)).

## Qué tiene estado

| Componente | ¿Tiene estado? | Qué pasa si se reinicia o se pierde                                                                     |
| ---------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| PostgreSQL | Sí             | Es la fuente de verdad. El plan gratuito de Supabase no la respalda: el equipo saca los respaldos       |
| API/worker | No             | Se reinicia sin perder datos. El estado vive en memoria y el worker lo recalcula en su primera pasada   |
| Redis      | Temporal       | Solo cuenta los límites de reportes entre instancias. Es opcional y no se usa en producción (sección 8) |
| Frontend   | No             | Son archivos estáticos                                                                                  |

Hasta que termina esa primera pasada, `GET /status` responde 503
([arquitectura](../arquitectura.md#dónde-vive-el-estado)). Fuente de la tabla:
[datos](../datos.md#qué-tiene-estado).

## Respaldo y recuperación

**Qué ofrece Supabase.** En el plan gratuito, nada automático: ni respaldo diario ni recuperación a un
momento (Point-in-Time Recovery). Los dos son de los planes pagos. Supabase pausa un proyecto gratuito tras
7 días de poca actividad, sin borrar datos. No esperamos una pausa, porque el worker consulta la base cada
30 s mientras Render esté despierto (D5), pero [respaldo](../respaldo.md#qué-ofrece-supabase-en-el-plan-gratuito)
dice que eso no está verificado. Las páginas de Supabase que lo sustentan están citadas ahí, con su fecha de
consulta.

**Qué hace el equipo.** Saca un respaldo de `banks`, `reports` y `pgmigrations` con `pg_dump` (formato
`custom`) y lo guarda fuera de Supabase y fuera del repositorio. Lo hace el responsable de datos cada semana,
antes de cada corte o demo y antes de cualquier migración que cambie o borre datos. El archivo no lleva
contraseñas, IP ni dispositivos. El procedimiento paso a paso, con sus comprobaciones, está en
[respaldo](../respaldo.md#cómo-sacar-un-respaldo).

**Qué se pierde sin respaldo.** Los reportes que llegaron después del último respaldo. `banks` la crea la
migración, y el estado lo recalcula el worker desde `reports`
([respaldo](../respaldo.md#qué-se-respalda)).

**Cómo se restaura.** Con `pg_restore --single-transaction --exit-on-error` sobre una base vacía, sin
correr antes `migrate up`. Después se comprueban los 10 bancos, el conteo de `reports` y que `pgmigrations`
liste cada archivo de `apps/api/migrations` ([respaldo](../respaldo.md#cómo-restaurar)).

### Qué se probó

El ensayo se hizo el 2026-12-11 **solo en PostgreSQL 17 local, en Docker**: se respaldó la base de
`compose.yaml` con 17 reportes de prueba y se restauró en otra base del mismo contenedor
([respaldo](../respaldo.md#ensayo-en-la-base-local)).

| Comprobación                               | Origen | Restaurada              |
| ------------------------------------------ | ------ | ----------------------- |
| Filas de `banks`                           | 10     | 10                      |
| Filas de `reports`                         | 17     | 17                      |
| Huella MD5 de todas las filas de `reports` | igual  | igual                   |
| Migraciones registradas en `pgmigrations`  | 1      | 1                       |
| `migrate up` sobre la restaurada           | —      | "No migrations to run!" |
| Restricciones de `reports` y su índice     | 4 y sí | 4 y sí                  |

El primer intento respaldaba el esquema `public` completo y falló con `schema "public" already exists`,
porque toda base nueva, también la de Supabase, ya trae ese esquema. Por eso el respaldo nombra las tablas
con `--table`.

**Lo que no se probó.**

- La restauración en un proyecto de Supabase, y el cambio de `DATABASE_URL` en Render que seguiría. Las
  pruebas no tocan una base remota (#93, [respaldo](../respaldo.md#cómo-restaurar)).
- El tiempo y el tamaño con los datos de producción. El archivo del ensayo pesó 7 KB.
- [PENDIENTE: confirmar que ya se sacó un respaldo real de la base de producción y dónde está guardado.
  `respaldo.md` documenta el procedimiento, pero no registra una corrida contra Supabase. Lo confirma el
  responsable de datos.]

## Crecimiento y retención

`reports` es lo único que crece. El plan gratuito de Supabase da 500 MB por proyecto
([respaldo](../respaldo.md#qué-ofrece-supabase-en-el-plan-gratuito)). Hoy la tabla no tiene partición ni
borrado, y el tamaño de una fila no se midió ([escalabilidad](../escalabilidad.md)).

[PENDIENTE: los totales por hora y el borrado de los reportes crudos a los 30 días (#39). El PR #163 sigue
abierto y no está en `main`. Cuando se fusione, su tabla entra en el respaldo
([respaldo](../respaldo.md#qué-se-respalda)) y esta sección se actualiza.]

Fuentes: [datos](../datos.md), [respaldo](../respaldo.md), [decisiones](../decisiones.md) (D4, D5, D17,
D18, D20, D21) y [`apps/api/migrations`](../../apps/api/migrations).
