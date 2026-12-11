# Respaldo y recuperación de la base de datos

Cómo se respalda PostgreSQL, cómo se restaura y el registro del ensayo. PostgreSQL es la fuente de
verdad ([datos](datos.md#qué-tiene-estado)). El proyecto de Supabase está en el plan gratuito, y ese
plan no trae respaldos automáticos, así que el respaldo lo saca el equipo (#40).

## Qué ofrece Supabase en el plan gratuito

| Qué                          | Plan gratuito (el nuestro)                                        | Planes pagos                                      |
| ---------------------------- | ----------------------------------------------------------------- | ------------------------------------------------- |
| Respaldo diario automático   | No incluido                                                       | Pro guarda 7 días; Team, 14; Enterprise, hasta 30 |
| Recuperación a un momento    | No incluida (Point-in-Time Recovery)                              | Complemento pagado: unos $100 al mes por 7 días   |
| Pausa por poca actividad     | Tras 7 días de poca actividad, con un correo de aviso antes       | Los proyectos pagos no se pausan                  |
| Después de una pausa         | Se reactiva con sus datos hasta 1 año después                     | No aplica                                         |
| Tamaño de la base            | 500 MB por proyecto                                               | No lo revisamos                                   |
| Recomendación para el gratis | Exportar los datos con la CLI (`db dump`) y guardar copias afuera | No aplica                                         |

- La pausa no borra datos. Supabase no define "poca actividad" en esas páginas. Mientras Render esté
  despierto, el worker consulta la base cada 30 s, y Better Stack mantiene despierto a Render (D5).
  Por eso no esperamos una pausa, pero no está verificado.
- Si un proyecto pasa más de 1 año pausado, ya no se reactiva desde el panel. Supabase dice que su
  archivo de respaldo se puede descargar desde el panel.
- No usamos Supabase Storage. Si se usara, sus archivos no entran en ningún respaldo de la base.

Fuentes, consultadas el 2026-12-09 y el 2026-12-11:

- Respaldos: https://supabase.com/docs/guides/platform/backups
- Precios y límites del plan gratuito: https://supabase.com/pricing
- Pausa de proyectos gratuitos: https://supabase.com/docs/guides/platform/free-project-pausing
- Proyectos pausados: https://supabase.com/docs/guides/platform/upgrading
- Respaldo y restauración entre proyectos: https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- Formas de conectarse: https://supabase.com/docs/guides/database/connecting-to-postgres

No encontramos en esas páginas el límite de conexiones del plan gratuito.

## Qué se respalda

El respaldo guarda las tres tablas nuestras del esquema `public`, con sus datos, sus restricciones y su
índice. Nada más: Supabase administra sus propios esquemas (`auth`, `storage` y otros).

| Tabla          | Qué guarda                                          | ¿Se puede reconstruir sin respaldo?               |
| -------------- | --------------------------------------------------- | ------------------------------------------------- |
| `banks`        | Los 10 bancos del MVP                               | Sí: los crea la migración                         |
| `reports`      | Cada reporte que llegó                              | No: es lo único que se pierde sin respaldo        |
| `pgmigrations` | Qué migraciones ya corrieron (node-pg-migrate, D18) | Sí, pero con ella la base restaurada queda al día |

Lo demás no necesita respaldo. El estado de cada par lo recalcula el worker desde `reports` cada
30 s. Los contadores de Redis vencen solos ([datos](datos.md#respaldo-y-recuperación)).

**Qué se pierde.** Los reportes que llegaron después del último respaldo. El respaldo es una foto: no
guarda nada que llegue después.

**Una tabla nueva.** Cada migración que cree una tabla tiene que sumar su `--table` al comando del
respaldo. El paso 3 del respaldo detecta una tabla que falta. Los totales por hora y el borrado de los
reportes de más de 30 días son trabajo pendiente de #39: cuando se fusione, su tabla entra aquí.

## Cómo sacar un respaldo

Lo saca el responsable de datos cada semana, antes de cada corte o demo, y antes de cualquier
migración que cambie o borre datos. Se necesita Docker; no hace falta instalar PostgreSQL.

1. Copia la URL de conexión del panel de Supabase (botón **Connect**). Usa la del **Session pooler**
   (puerto 5432). La conexión directa es solo IPv6 en el plan gratuito, y la `DATABASE_URL` de Render
   usa el pooler en modo transacción (puerto 6543, D17), que Supabase no recomienda para respaldos.
   La contraseña está en el gestor del equipo (D13).

2. Guarda la URL sin que quede en el historial de la terminal y saca el respaldo en una carpeta fuera
   del repositorio:

   ```sh
   mkdir -p ~/respaldos-mcb && cd ~/respaldos-mcb
   read -rs BACKUP_SOURCE_URL && export BACKUP_SOURCE_URL   # pega la URL y presiona Enter
   docker run --rm -e BACKUP_SOURCE_URL -v "$PWD:/respaldos" postgres:17-alpine sh -c \
     'pg_dump "$BACKUP_SOURCE_URL" --table=public.banks --table=public.reports --table=public.pgmigrations \
      --format=custom --no-owner --no-privileges --file="/respaldos/mcb-$(date -u +%Y-%m-%d).dump"'
   ```

   `postgres:17-alpine` trae `pg_dump` 17, la misma versión mayor que Supabase (#19).

3. Revisa que no falte ninguna tabla. Este comando lista las tablas de `public` en la base:

   ```sh
   docker run --rm -e BACKUP_SOURCE_URL postgres:17-alpine sh -c \
     'psql "$BACKUP_SOURCE_URL" -At -c "select tablename from pg_tables where schemaname = '\''public'\'' order by 1"'
   ```

   Tienen que salir exactamente `banks`, `pgmigrations` y `reports`. Si sale otra, súmala al paso 2.

4. Revisa el archivo. Tiene que listar `TABLE DATA` de las tres tablas:

   ```sh
   docker run --rm -v "$PWD:/respaldos" postgres:17-alpine pg_restore --list /respaldos/mcb-AAAA-MM-DD.dump
   ```

5. Sube el archivo a la carpeta compartida del equipo y borra la variable con `unset BACKUP_SOURCE_URL`.
   El archivo no lleva contraseñas, IP ni dispositivos, pero nunca va en el repositorio.

## Cómo restaurar

La restauración va a una base **vacía**: un proyecto nuevo de Supabase (el plan gratuito admite 2
proyectos activos) o una base local. No corras `migrate up` antes: el respaldo trae las tablas, y la
restauración falla si ya existen.

1. Consigue la URL de la base vacía. En un proyecto nuevo de Supabase, es la del Session pooler, igual
   que en el respaldo.

2. Restaura. `--single-transaction` y `--exit-on-error` hacen que un error no deje la base a medias:

   ```sh
   cd ~/respaldos-mcb
   read -rs RESTORE_TARGET_URL && export RESTORE_TARGET_URL   # pega la URL y presiona Enter
   docker run --rm -e RESTORE_TARGET_URL -v "$PWD:/respaldos" postgres:17-alpine sh -c \
     'pg_restore --dbname="$RESTORE_TARGET_URL" --no-owner --no-privileges --single-transaction --exit-on-error \
      /respaldos/mcb-AAAA-MM-DD.dump'
   ```

3. Comprueba los datos y las migraciones:

   ```sh
   docker run --rm -e RESTORE_TARGET_URL postgres:17-alpine sh -c \
     'psql "$RESTORE_TARGET_URL" -c "select count(*) from banks" \
      -c "select count(*), max(created_at) from reports" -c "select name from pgmigrations order by id"'
   ```

   `banks` tiene que dar 10, y `reports` lo mismo que en la base de origen al momento del respaldo.
   `pgmigrations` tiene que listar cada archivo de [`apps/api/migrations`](../apps/api/migrations).

4. Si fue un proyecto nuevo de Supabase, cambia `DATABASE_URL` en Render por la URL del pooler en modo
   transacción del proyecto nuevo (puerto 6543, D17), y redespliega. El worker recalcula el estado en
   su primera pasada.

5. Borra la variable con `unset RESTORE_TARGET_URL`.

Los pasos 1 a 3 se ensayaron en local (abajo). La restauración en un proyecto de Supabase y el cambio
en Render no se han ensayado: las pruebas no tocan una base remota (#93).

## Ensayo en la base local

Cualquiera puede repetirlo. Usa la base de [`compose.yaml`](../compose.yaml) como si fuera la de
producción y restaura en otra base del mismo contenedor. Desde la raíz del repositorio:

```sh
docker compose up -d --wait postgres
export DATABASE_URL=postgres://mcb:mcb@localhost:5432/mcb
pnpm --filter api migrate up
pnpm --filter api seed:demo                                   # 17 reportes de prueba

mkdir -p ~/respaldos-mcb
export BACKUP_SOURCE_URL=postgres://mcb:mcb@host.docker.internal:5432/mcb
docker run --rm --add-host=host.docker.internal:host-gateway -e BACKUP_SOURCE_URL \
  -v "$HOME/respaldos-mcb:/respaldos" postgres:17-alpine sh -c \
  'pg_dump "$BACKUP_SOURCE_URL" --table=public.banks --table=public.reports --table=public.pgmigrations \
   --format=custom --no-owner --no-privileges --file=/respaldos/ensayo.dump'

docker compose exec postgres createdb -U mcb mcb_restore
export RESTORE_TARGET_URL=postgres://mcb:mcb@host.docker.internal:5432/mcb_restore
docker run --rm --add-host=host.docker.internal:host-gateway -e RESTORE_TARGET_URL \
  -v "$HOME/respaldos-mcb:/respaldos" postgres:17-alpine sh -c \
  'pg_restore --dbname="$RESTORE_TARGET_URL" --no-owner --no-privileges --single-transaction --exit-on-error \
   /respaldos/ensayo.dump'

docker compose exec postgres psql -U mcb -d mcb_restore -c 'select count(*), max(id) from reports'
DATABASE_URL=postgres://mcb:mcb@localhost:5432/mcb_restore pnpm --filter api migrate up   # "No migrations to run!"
docker compose exec postgres dropdb -U mcb mcb_restore                                    # limpia
```

`host.docker.internal` es la máquina vista desde un contenedor; `--add-host` lo define también en
Linux.

**Resultado del ensayo del 2026-12-11.** Con PostgreSQL 17 en Docker. El puerto 5432 estaba ocupado por
otro proyecto, así que el ensayo usó el 55432; los comandos son los mismos.

| Comprobación                                            | Origen  | Restaurada              |
| ------------------------------------------------------- | ------- | ----------------------- |
| Filas de `banks`                                        | 10      | 10                      |
| Filas de `reports`                                      | 17      | 17                      |
| `id` más alto de `reports`                              | 17      | 17                      |
| Huella MD5 de todas las filas de `reports`              | `be26…` | `be26…`                 |
| Migraciones registradas en `pgmigrations`               | 1       | 1                       |
| `migrate up` sobre la restaurada                        | —       | "No migrations to run!" |
| Restricciones de `reports` (llave, 2 foráneas, `check`) | 4       | 4                       |
| Índice `reports_created_at_idx`                         | Sí      | Sí                      |
| `id` de un reporte nuevo en la restaurada               | —       | 18                      |

- El archivo pesó 7 KB, y cada paso tardó segundos. Con los datos de producción no se midió.
- El primer intento respaldaba el esquema `public` completo (`--schema=public`) y la restauración falló:
  `schema "public" already exists`. Toda base nueva trae ese esquema, también en Supabase. Por eso el
  respaldo nombra las tablas con `--table`.
