# 6. Contenedores

La API es el único componente que corre en Docker (D2). El worker corre dentro del mismo proceso (D1),
así que un solo contenedor lleva los dos. El frontend son archivos estáticos que sirve la CDN de
Vercel y no usa Docker (D3). El PostgreSQL y el Redis de `compose.yaml` existen solo para desarrollar
y para el CI; en producción son Supabase y Upstash. Este texto resume el
[documento del contenedor](../contenedor.md), que tiene el detalle.

## El Dockerfile

El archivo es [`apps/api/Dockerfile`](../../apps/api/Dockerfile). Tiene tres etapas y solo la última
llega a producción.

| Etapa     | Parte de         | Qué hace                                                                                                                                                                        | Por qué existe                                                                        |
| --------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `base`    | `node:24-alpine` | Activa `corepack`, que instala la versión de pnpm fijada en `packageManager`                                                                                                    | Las otras etapas parten de aquí y no repiten la preparación                           |
| `build`   | `base`           | Instala las dependencias con `pnpm install --frozen-lockfile --filter api --ignore-scripts`, compila TypeScript a `dist/` y arma en `/out` una copia con solo las de producción | El compilador y las herramientas de prueba se necesitan para compilar, no para correr |
| `runtime` | `node:24-alpine` | Copia `/out` desde `build`, fija `NODE_ENV=production`, cambia al usuario `node` y arranca `node dist/server.js`                                                                | Es la imagen final: parte de cero y solo recibe lo que copia                          |

## Estrategia de construcción

- **Contexto en la raíz del repositorio.** El comando es `docker build -f apps/api/Dockerfile .`.
  El lockfile y `pnpm-workspace.yaml` viven en la raíz, y la instalación los necesita.
- **Capas ordenadas para la caché.** Primero se copian el lockfile y los `package.json`, y se
  instalan las dependencias. Después se copia el código. Si solo cambia el código, Docker reutiliza
  la capa de dependencias.
- **Instalación reproducible.** `--frozen-lockfile` falla si `package.json` y `pnpm-lock.yaml` no
  coinciden, así que la imagen usa las versiones del lockfile.
- **Solo dependencias de producción.** `pnpm --filter api deploy --legacy --prod /out` copia el
  paquete `api` con las dependencias de `dependencies` de [`apps/api/package.json`](../../apps/api/package.json).
  `--legacy` pide la implementación clásica de `pnpm deploy`. El código compilado entra con
  `cp -r apps/api/dist /out/dist`.
- **Etapa final sin compilador.** `runtime` empieza otra vez desde `node:24-alpine` y no hereda nada
  de `build` salvo `/out`. TypeScript, Vitest y `tsx` quedan fuera.
- **Contexto limpio.** [`.dockerignore`](../../.dockerignore) deja fuera `node_modules`, `dist`,
  `.git`, `.github`, `.husky`, `apps/web` y todo `.env` salvo `.env.example`. Ningún secreto local
  entra en la imagen.

## Decisiones

| Decisión                   | Qué se eligió                                                                     | Por qué                                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Un contenedor, no dos      | API y worker en el mismo proceso (D1)                                             | Render no tiene plan gratuito para workers ni cron, y cabe un solo servicio gratuito (D5)                                                    |
| Imagen base                | `node:24-alpine`, variante pequeña de la imagen oficial de Node                   | Node 24 coincide con `.node-version` y con `engines` del `package.json` raíz                                                                 |
| Usuario                    | `USER node`, no `root`                                                            | Quien explote una falla de la API no tiene permisos de administrador dentro del contenedor                                                   |
| Puerto                     | `PORT`, con `3000` por defecto; `EXPOSE 3000` solo lo documenta                   | Render define `PORT` para cada servicio                                                                                                      |
| Interfaz de red            | `HOST=0.0.0.0` por defecto                                                        | Con `127.0.0.1`, ni `docker run -p` ni Render llegan a la API (prueba del 2026-10-21 en [contenedor](../contenedor.md#el-puerto-y-host0000)) |
| Variables                  | La imagen solo fija `NODE_ENV`. Los valores reales viven en el servicio de Render | Ningún secreto va en la imagen ni en el repositorio. La tabla de variables está en [contenedor](../contenedor.md#variables-de-entorno)       |
| `HEALTHCHECK`              | Llama a `/health` cada 30 s                                                       | Docker marca el contenedor `unhealthy` en local. Render no lo usa: su chequeo se configura en el servicio                                    |
| Arranque sin configuración | Sin `DATABASE_URL` la API escribe el motivo y termina con código 1                | Una imagen mal configurada falla al arrancar, no responde a medias (#20)                                                                     |

## Ejecución

Desde la raíz del repositorio:

```sh
docker build -f apps/api/Dockerfile -t mcb-api .
docker compose up -d --wait postgres
docker run --rm --network host -e DATABASE_URL=postgresql://mcb:mcb@localhost:5432/mcb mcb-api
curl localhost:3000/health   # {"status":"ok","database":"ok"}
```

En producción, Render arranca un contenedor de esta imagen en cada despliegue. El job `deploy` del
CI lo dispara con el commit fusionado (ver la sección 9).

## Qué comprueba el CI sobre la imagen

El job `docker` de [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) corre en cada PR y en
cada push a `main`. Hace cuatro comprobaciones:

1. `docker compose config -q` valida `compose.yaml`.
2. Construye la imagen con `docker/build-push-action`, sin publicarla.
3. Arranca la imagen sin `DATABASE_URL` y exige que termine con error y diga `DATABASE_URL is not set`.
4. Arranca la imagen con PostgreSQL y exige `{"status":"ok","database":"ok"}` en `/health` en 30 s.
   Si el contenedor termina antes, el job falla de inmediato y muestra su log.

## Medición del 2026-12-10

Se construyó la imagen del commit actual en una máquina local y se midió:

| Qué                                          | Resultado                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| `docker images`, tamaño del disco            | 383 MB                                                                   |
| `du -sh /app` dentro de la imagen            | 113,7 MB                                                                 |
| `ls node_modules` dentro de la imagen        | `@fastify`, `@sentry`, `fastify`, `node-pg-migrate`, `pg` y `redis`      |
| `id` y `$NODE_ENV` dentro de la imagen       | `uid=1000(node)` y `production`                                          |
| `GET /health` y `GET /status` con PostgreSQL | 200 con `{"status":"ok","database":"ok"}`, y 200 con los pares de bancos |

La medición del 2026-10-21 en el documento del contenedor decía 261 MB. La imagen creció desde entonces
porque la API sumó dependencias, y no se midió cuánto aporta cada una.

## Límites conocidos

- La imagen final incluye una copia de `src/` y de los archivos de configuración de la API, porque
  `pnpm deploy` copia todo el paquete. No se ejecutan y no tienen secretos, pero sobran.
- El CI audita las dependencias de producción (`pnpm audit:prod`), pero no escanea la imagen final.
- Solo la API está contenerizada. Es suficiente para el problema: el frontend es estático y las
  bases son servicios administrados.

Fuentes: [contenedor](../contenedor.md), [arquitectura](../arquitectura.md) y las decisiones D1, D2,
D3 y D5 en [decisiones](../decisiones.md).
