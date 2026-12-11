# El contenedor de la API

La API es el único componente que corre en Docker (D2). Este documento explica la imagen, el
contenedor, el puerto, las variables y cómo se ejecuta. El archivo está en
[`apps/api/Dockerfile`](../apps/api/Dockerfile).

- **Imagen.** El molde: un sistema de archivos con Node.js, el código compilado y sus dependencias.
  Se construye una vez y no cambia.
- **Contenedor.** Una imagen en ejecución. Render arranca un contenedor desde la imagen en cada
  despliegue; en local lo arranca `docker run`.

## Las etapas del Dockerfile

El Dockerfile tiene tres etapas. Solo la última llega a producción; las otras dos existen para
construirla.

| Etapa     | Parte de                    | Qué hace                                                                                                           | Por qué existe                                                                                  |
| --------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `base`    | `node:24-alpine`            | Activa `corepack`, que instala la versión de pnpm fijada en `package.json`                                         | Las otras etapas parten de aquí y no repiten la preparación                                     |
| `build`   | `base`                      | Instala todas las dependencias, compila TypeScript a `dist/` y arma en `/out` una copia con solo las de producción | El compilador y las herramientas de prueba se necesitan para compilar, pero no para correr      |
| `runtime` | `node:24-alpine` (de nuevo) | Copia `/out` desde `build`, fija `NODE_ENV=production`, cambia al usuario `node` y arranca `node dist/server.js`   | Es la imagen final: parte de cero y solo recibe lo que copia, así que no hereda nada de `build` |

Detalles de cada etapa:

- **Contexto de construcción.** Es la raíz del repositorio, no `apps/api`, porque
  `pnpm-lock.yaml` y `pnpm-workspace.yaml` viven ahí.
- **Orden de las copias en `build`.** Primero se copian el lockfile y los `package.json`, y se
  instalan las dependencias. Después se copia el código. Si solo cambia el código, Docker reutiliza
  la capa de dependencias desde su caché y la construcción es más rápida.
- **`--frozen-lockfile`.** La instalación falla si `package.json` y `pnpm-lock.yaml` no coinciden.
  Así la imagen usa exactamente las versiones del lockfile.
- **`pnpm deploy --prod /out`.** Copia el paquete `api` a `/out` con sus dependencias de
  producción (`fastify` y `@fastify/cors`), sin las de desarrollo.
- **`USER node`.** El proceso no corre como `root`. Si alguien explota una falla de la API, no
  tiene permisos de administrador dentro del contenedor.
- **`.dockerignore`.** Deja fuera del contexto `node_modules`, `dist`, `.git`, el frontend y todo
  archivo `.env`. Así ningún secreto local entra en la imagen.

### ¿Por qué la imagen final no tiene el compilador?

Porque la etapa `runtime` empieza otra vez desde `node:24-alpine` y solo copia `/out`. TypeScript
(`tsc`), Vitest y `tsx` son dependencias de desarrollo: se instalan en `build` para compilar, y
`pnpm deploy --prod` las deja fuera de `/out`. La imagen final no las necesita, porque ejecuta el
JavaScript ya compilado en `dist/`.

Una imagen sin el compilador pesa menos, arranca más rápido y tiene menos paquetes con posibles
vulnerabilidades. Comprobación del 2026-10-21: en la imagen final, `node_modules` solo tiene
`fastify` y `@fastify`, y no existe `node_modules/typescript`. La imagen pesa 261 MB.

La imagen final sí incluye una copia de `src/` y de los archivos de configuración de la API
(`tsconfig*.json`, `vitest.config.ts`), porque `pnpm deploy` copia todo el paquete. No se ejecutan
ni tienen secretos, pero sobran.

## El puerto y `HOST=0.0.0.0`

- La API escucha en el puerto que dice la variable `PORT`, y en `3000` si no está definida.
  `EXPOSE 3000` documenta ese puerto; no lo abre por sí solo.
- Render define `PORT` para cada servicio y dirige el tráfico a ese puerto. Por eso la API lee
  `PORT` en vez de fijar el número.
- La API escucha en `0.0.0.0`, todas las interfaces de red del contenedor. Si escuchara en
  `127.0.0.1`, solo aceptaría conexiones desde dentro del mismo contenedor, y ni `docker run -p`
  ni Render podrían llegar a ella. Prueba del 2026-10-21: con `-e HOST=127.0.0.1`, `curl` desde
  la máquina no recibe respuesta; con el valor por defecto responde `/health`.
- `HEALTHCHECK` le pide a Docker que llame a `/health` cada 30 s y marque el contenedor como
  `unhealthy` si no responde. Render no usa esta instrucción: su chequeo se configura en el
  servicio (#8).

## Variables de entorno

| Variable                           | Valor por defecto                            | Para qué sirve                                                                                                                                                                                                                                                                                                  |
| ---------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                             | `3000`                                       | Puerto en el que escucha la API. Render lo define.                                                                                                                                                                                                                                                              |
| `HOST`                             | `0.0.0.0`                                    | Interfaz en la que escucha la API (ver arriba).                                                                                                                                                                                                                                                                 |
| `LOG_LEVEL`                        | `info`                                       | Nivel de detalle de los logs de Fastify: `fatal`, `error`, `warn`, `info`, `debug`, `trace` o `silent`. Otro valor detiene el arranque.                                                                                                                                                                         |
| `CORS_ORIGIN`                      | sin valor: CORS apagado                      | Dominio del frontend que puede llamar a la API desde el navegador, por ejemplo la URL de Vercel.                                                                                                                                                                                                                |
| `NODE_ENV`                         | `production` en la imagen                    | Le dice a las librerías que corren en producción. El Dockerfile la fija; no hace falta pasarla.                                                                                                                                                                                                                 |
| `DATABASE_URL`                     | sin valor: la API no arranca                 | URL de PostgreSQL. En local, la de `compose.yaml`; en producción, la del pooler de Supabase.                                                                                                                                                                                                                    |
| `REDIS_URL`                        | sin valor: los límites viven solo en memoria | URL `redis://` o `rediss://` de Redis, para los contadores de los límites (#30). En local, `compose.yaml` publica un Redis en el puerto 6379.                                                                                                                                                                   |
| `DB_POOL_MAX`                      | `10`                                         | Conexiones abiertas a PostgreSQL como máximo, de 1 a 15 (el límite de Supabase).                                                                                                                                                                                                                                |
| `STATUS_INTERVAL_MS`               | `30000`                                      | Cada cuántos milisegundos el worker recalcula el estado, de 1000 a 3600000 (#21).                                                                                                                                                                                                                               |
| `RATE_LIMIT_IP_MAX`                | `60`                                         | Reportes que acepta una IP en su ventana, de 1 a 10000 (#30). Al pasarlo, `POST /reports` responde 429.                                                                                                                                                                                                         |
| `RATE_LIMIT_FALLBACK_IP_MAX`       | `10`                                         | Reportes que acepta una IP en su ventana mientras Redis no responde, de 1 a 10000 (#38). Cada instancia los cuenta en su memoria. Si es mayor que `RATE_LIMIT_IP_MAX`, rige `RATE_LIMIT_IP_MAX`.                                                                                                                |
| `RATE_LIMIT_IP_WINDOW_SECONDS`     | `900`                                        | Duración en segundos de la ventana del límite por IP, de 1 a 86400 (#30).                                                                                                                                                                                                                                       |
| `RATE_LIMIT_DEVICE_WINDOW_SECONDS` | `900`                                        | Duración en segundos de la ventana del límite por dispositivo y par de bancos, de 1 a 86400 (#30). El valor por defecto son 15 minutos: un reporte por dispositivo, par y ventana.                                                                                                                              |
| `TRUST_PROXY_HOPS`                 | `1`                                          | Cuántos proxies hay delante de la API, de 0 a 5, para que la API lea la IP real de quien llama. Render agrega uno. Con `0`, todos los visitantes comparten la dirección del proxy y el límite por IP los contaría juntos. Un valor mayor que el real deja que quien llama escoja su IP (#30).                   |
| `SENTRY_DSN`                       | sin valor: no envía ningún error             | DSN de Sentry del proyecto `api` (Node.js), con el formato `https://clave@host/id`. Con ella, la API envía a Sentry cada error que llega a su manejador de errores y termina en 5xx (no el 503 de `/health` ni de `/status`). Otro formato detiene el arranque. Se define en Render y no está en `.env.example` |

Si falta `DATABASE_URL`, o si `DB_POOL_MAX` no es un número de 1 a 15 (o `STATUS_INTERVAL_MS`, `RATE_LIMIT_IP_MAX`, `RATE_LIMIT_FALLBACK_IP_MAX`,
`RATE_LIMIT_IP_WINDOW_SECONDS`, `RATE_LIMIT_DEVICE_WINDOW_SECONDS` o `TRUST_PROXY_HOPS` no son un número válido), la API escribe el motivo y
termina con código 1 antes de escuchar (#20). `REDIS_URL` es opcional: si falta, la API arranca y los
contadores de los límites viven solo en memoria; si no es una URL `redis://` o `rediss://`, la API también termina con
código 1. `SENTRY_DSN` también es opcional: si falta o está vacía, la API arranca y no envía ningún error; si no tiene el formato de DSN de Sentry, termina con
código 1 y no imprime el valor. Con `SENTRY_DSN`, una promesa rechazada sin capturar se envía a Sentry y después la API termina con código 1, como sin Sentry. Los valores
reales nunca van en la imagen ni en el repositorio: en producción viven en las variables del servicio de Render.
Terraform declara esas variables en [`infra/terraform/modules/render`](../infra/terraform/modules/render/main.tf), sin sus valores secretos (#63).

Las variables del frontend no entran en la imagen: SvelteKit las lee al construir el sitio, y en
producción las define Vercel.

| Variable                | Valor por defecto                                        | Para qué sirve                                                                                                                                                                                                                                      |
| ----------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_STATUS_URL`     | sin valor: la pantalla pide `PUBLIC_API_URL` + `/status` | Dónde pide el estado la pantalla. En Vercel es `/api/status`, el rewrite de `apps/web/vercel.json` que la CDN guarda 10 s (D26). Se define en Vercel, en Production y Preview, y no está en `.env.example`                                          |
| `PUBLIC_SENTRY_DSN`     | sin valor: no envía ningún error                         | DSN de Sentry del proyecto `web` (Svelte, navegador). El prefijo `PUBLIC_` la expone al navegador y su valor se fija al construir. Se define en Vercel, en Production y Preview, y no está en `.env.example`. El navegador no envía datos de sesión |
| `PUBLIC_SENTRY_RELEASE` | sin valor: los errores no llevan `release`               | Opcional. Versión que el navegador pone como `release` en cada error, por ejemplo el commit desplegado. Su valor se fija al construir. No está en `.env.example`                                                                                    |

`SENTRY_DSN` y `PUBLIC_SENTRY_DSN` no están en `.env.example`: ese archivo no se pudo editar en el PR
de #42. Hay que agregarlas allí, vacías. Cómo se usan y qué se envía está en
[Arquitectura](arquitectura.md#errores-y-logs).

## Construir y ejecutar la imagen en local

Desde la raíz del repositorio:

```sh
docker build -f apps/api/Dockerfile -t mcb-api .
docker compose up -d --wait postgres
docker run --rm --network host -e DATABASE_URL=postgresql://mcb:mcb@localhost:5432/mcb mcb-api
curl localhost:3000/health   # {"status":"ok","database":"ok"}
```

- `-f apps/api/Dockerfile` indica el Dockerfile; el `.` final es el contexto: la raíz.
- `--network host` deja que el contenedor llegue al PostgreSQL de `compose.yaml` en `localhost` (en
  Linux). En macOS o Windows usa `-p 3000:3000` y `host.docker.internal` en vez de `localhost` en la URL.
- `--rm` borra el contenedor al detenerlo.
- Para pasar otra variable, agrega otro `-e`, por ejemplo `-e LOG_LEVEL=debug`.
- `docker ps` muestra el estado del `HEALTHCHECK`: `healthy` o `unhealthy`.

El CI hace lo mismo en cada PR (job `docker`): construye la imagen, comprueba que no arranca sin
`DATABASE_URL`, la arranca con el PostgreSQL de `compose.yaml` y exige
`{"status":"ok","database":"ok"}` en `/health` (ver [Calidad](calidad.md)).
