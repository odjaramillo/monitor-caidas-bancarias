# Banco de preguntas por componente

Preguntas que el profesor puede hacer en el segundo corte y en la defensa final, con la respuesta
que sale de los documentos del repositorio. Cualquier integrante puede recibir cualquier pregunta
(40 % de la nota es dominio individual, enunciado p. 7). El responsable de cada bloque es el dueño de
esa pieza según el [README](../../README.md#equipo), pero los cinco deben poder responder todo.

Cómo leerlo:

- **R.** es la respuesta corta, para decirla en voz alta en menos de un minuto.
- **Fuente** es el archivo donde está el detalle. Si el profesor insiste, se abre ese archivo.
- Una respuesta marcada con [PENDIENTE] depende de trabajo que todavía no se integra. No la
  respondas como si existiera. Di qué falta y qué hace hoy el sistema.
- La palabra "caído" no se usa para un banco (R4): se dice "N personas reportan problemas con...".

## Las seis preguntas del enunciado (p. 7)

**¿Qué componente de la arquitectura es stateful y por qué?**
R. PostgreSQL es el componente con estado: guarda los bancos y los reportes, y es la fuente de verdad.
Redis guarda estado temporal (los contadores de los límites) y se puede reconstruir. El estado de cada
par de bancos vive en la memoria del proceso, pero es derivado: el worker lo recalcula desde PostgreSQL
en su primera pasada. La API, el worker y el frontend no guardan datos que se puedan perder.
Fuente: [datos](../datos.md#qué-tiene-estado), [arquitectura](../arquitectura.md#dónde-vive-el-estado).

**¿Qué ocurre si la base de datos o el servicio de caché deja de responder?**
R. Si cae PostgreSQL: `POST /reports` responde 503 y el reporte no se guarda, `GET /health` responde 503, y
`GET /status` sigue respondiendo con el último estado porque el worker conserva su copia. Si cae Redis:
`GET /status` no cambia, porque no usa Redis, y `POST /reports` sigue aceptando reportes con un límite por
IP más bajo (10 en vez de 60) contado en memoria. La "caché" del estado es la CDN de Vercel, no Redis (D26).
Se comprobó en local el 2026-12-10: ver la [simulación de fallos](simulacion-de-fallos.md).
Fuente: [arquitectura](../arquitectura.md#si-algo-falla), D26 y D27 en [decisiones](../decisiones.md).

**¿Qué desencadena el despliegue y qué etapas ejecuta el pipeline?**
R. Un PR hacia `main` corre `checks`, `docker`, `secrets` e `issue`. Al fusionar, el push a `main` corre el CI
otra vez y, si pasan los tres jobs, corre `deploy`: llama al Deploy Hook de Render con el commit fusionado
y consulta `/health` hasta que responde 200 con ese commit. Vercel despliega el frontend por su cuenta en
cada push a `main`.
Fuente: [sección 9 del informe](../informe/09-ci-cd.md), [README](../../README.md#ci-y-despliegue).

**¿Dónde se almacenan las credenciales y cómo se evita versionarlas?**
R. En las variables de entorno de cada plataforma (Render y Vercel), en el secreto del repositorio
`RENDER_DEPLOY_HOOK_URL` de GitHub y en el `.env` local, que está en `.gitignore`. El repositorio solo trae
`.env.example`, sin valores reales. gitleaks revisa cada commit de todas las ramas en cada PR y en cada
push a `main`, y `.dockerignore` deja los `.env` fuera de la imagen.
Fuente: [calidad](../calidad.md), [contenedor](../contenedor.md#variables-de-entorno).

**¿Por qué se seleccionó esta base de datos o plataforma y qué alternativa se descartó?**
R. PostgreSQL en Supabase: relacional, administrada y gratuita; el esquema usa llaves foráneas, un
`check` en el tipo de falla y un índice para la ventana de 15 minutos (D4). Render para la API: corre
nuestra imagen Docker sin administrar un servidor, y se mantiene despierta con un monitor (D5). Se
descartaron Render Starter ($7 al mes), los créditos de AWS (piden tarjeta internacional) y Azure for
Students (no calificamos, 2026-10-21). Para el backend, NestJS y Go (D2); para el frontend, SvelteKit con
servidor (D3).
Fuente: [decisiones](../decisiones.md) (D2 a D5). La alternativa a PostgreSQL como motor no está
escrita en D4: ver "Huecos" al final.

**¿Qué cambiaría si la aplicación recibiera cien veces más tráfico?**
R. Las lecturas, que son la mayoría, ya pasan por la CDN de Vercel: Render recibe una petición de estado
cada 10 s por región, sin importar cuánta gente mire. Lo que escala con el tráfico son los reportes, que
se escriben en PostgreSQL uno por uno. La propuesta anticipa que lo primero en ceder serían la instancia
única del plan gratuito de Render y el pool de 15 conexiones de Supabase. La prueba de carga
([carga](../carga.md)) midió la instancia: con 1 CPU la API no se acercó a su límite, y con 0,1 CPU, lo que
Render da gratis, se saturó cerca de 405 lecturas y 41 reportes por segundo. El pool no se midió contra
Supabase. Los
pasos son: más instancias de la API (cada una con su
worker y un `DB_POOL_MAX` que no pase 15 en total), y como paso siguiente el stream de Redis delante de
PostgreSQL, que se descartó para el MVP (D21).
[PENDIENTE: el análisis de cuellos de botella con esos datos es #36. No cites esos números como capacidad de
Render: la prueba corrió en local y no mide la CDN.]
Fuente: [datos](../datos.md#la-caché-del-estado-la-cdn-de-vercel), [arquitectura](../arquitectura.md#dónde-vive-el-estado).

## API (Luis Torres)

**¿Qué endpoints tiene y qué hace cada uno?**
R. Tres: `POST /reports` guarda un reporte, `GET /status` devuelve el nivel de cada par de bancos desde la
memoria, y `GET /health` dice si la API llega a PostgreSQL. Fuente: [api](../api.md).

**¿Cómo valida un reporte?**
R. Con JSON Schema en Fastify. Rechaza con 400 un campo de más, un valor fuera de las listas de bancos y
tipos, y un número donde va texto (no hay coerción). Si el banco no existe, la llave foránea de PostgreSQL
también lo rechaza y la API responde 400. Fuente: [api](../api.md), `apps/api/src/app.ts`, `errors.ts`.

**¿Qué responde la API cuando algo sale mal?**
R. Un solo manejador de errores traduce todo: 400 (esquema o banco inexistente), 404, 429 (límites, con
`Retry-After`), 500 (error inesperado) y 503 (la base no responde o el estado no se calculó). Todas tienen
la misma forma JSON de Fastify. Fuente: [api](../api.md#errores), `apps/api/src/errors.ts`.

**¿Cómo evita que una persona o un bot llene la base de reportes falsos?**
R. Con dos límites antes de guardar: un reporte por dispositivo, par de bancos y 15 minutos, y 60 reportes por
IP en 15 minutos. Al pasarlos responde 429. Antes de los límites va el CAPTCHA invisible de Turnstile: la API
verifica el token del formulario contra Cloudflare y responde 403 si falta o lo rechazan. Si Cloudflare no
responde, el reporte pasa con un límite por IP más bajo (10) y el error queda en el log. Sin
`TURNSTILE_SECRET_KEY`, la API no verifica nada.
[PENDIENTE: las claves de Turnstile todavía no están en producción (#27).]
Fuente: [api](../api.md#límites).

**¿Cómo sabe la API la IP real de quien llama, si Render pone un proxy delante?**
R. Por `TRUST_PROXY_HOPS` (1 por defecto): toma la dirección que está a esa cantidad de saltos de la API,
así que una cabecera falsificada por el cliente no la cambia. Con 0, todos los visitantes compartirían la
IP del proxy. Fuente: [contenedor](../contenedor.md#variables-de-entorno), `apps/api/src/start.ts`.

**¿Por qué CORS y cómo está configurado?**
R. El frontend vive en otro dominio (Vercel). La API acepta solo el origen de `CORS_ORIGIN` y permite las
cabeceras `Content-Type` y `X-Device-Id`. Sin la variable, CORS queda apagado. CORS lo aplica el navegador:
no frena a `curl`, para eso están los límites. Fuente: [api](../api.md#cors).

**¿Cómo se conecta a la base y qué pasa si se llena el pool?**
R. Con `pg` y un pool de 10 conexiones por defecto (`DB_POOL_MAX`, de 1 a 15, el límite de Supabase). Si la
base no responde, la conexión falla a los 5 s y la ruta responde 503. Las conexiones inactivas se
devuelven a los 30 s. Fuente: D17 en [decisiones](../decisiones.md), `apps/api/src/db.ts`.

**¿Qué pasa cuando Render detiene el contenedor?**
R. Render envía SIGTERM. La API cierra el servidor, espera la pasada del worker en curso, envía a Sentry lo
pendiente (hasta 2 s), cierra Redis y el pool, y termina. Fuente: `apps/api/src/server.ts`, `start.ts`.

## Worker (Fernando Liendo)

**¿Qué hace el worker y cada cuánto?**
R. Cada 30 s (`STATUS_INTERVAL_MS`) lee de PostgreSQL los reportes de los últimos 15 minutos y el historial
por hora, calcula el nivel de cada uno de los 100 pares y lo deja en memoria. Son 3 consultas por pasada,
sin importar cuántos pares haya. Fuente: [arquitectura](../arquitectura.md#los-tres-flujos), `status-reader.ts`.

**¿Por qué el worker está dentro de la API y no es un servicio aparte?**
R. Render no tiene plan gratuito para workers ni cron (D5), y así el equipo defiende una sola pieza (D1).
Cuesta que el worker y la API compartan el fallo del proceso, y que cada instancia nueva traiga su propio
worker. Fuente: D1 en [decisiones](../decisiones.md).

**¿Qué pasa si el worker falla?**
R. Hay dos casos. Si una pasada falla (por ejemplo, la base no responde), el worker registra
`status pass failed` y conserva el último estado: es mejor un estado un poco viejo que ninguno. La siguiente
pasada reintenta. Si el proceso entero termina, todo se reinicia: el estado se pierde y `GET /status`
responde 503 (sin caché) hasta que termina la primera pasada; los reportes siguen en PostgreSQL.
No hay un worker que pueda caer solo, porque corre dentro del proceso de la API.
[PENDIENTE: el aviso de estado viejo en la pantalla (a los 3 minutos) está en #26 y todavía no está
integrado.] Fuente: `apps/api/src/status-worker.ts`, [arquitectura](../arquitectura.md#si-algo-falla).

**¿Qué pasa si una pasada tarda más que el intervalo?**
R. No se apilan: un tick se salta mientras otra pasada sigue en curso. Fuente: `status-worker.ts`.

**¿Cómo decide el nivel de un par?**
R. Por conteo de reportes en 15 minutos: 0 es `normal`, de 1 a 4 es `posibles_problemas` y 5 o más es
`muchos_reportes` (D19). Si el par tiene historial suficiente, además compara con su línea base por hora: el
promedio por ventana de 15 minutos a esa hora (UTC-4) en 14 días, con reportes en al menos 3 días distintos.
Con línea base, sube de nivel solo si pasa el umbral fijo y llega a 2 veces (posibles problemas) o 4 veces
(muchos reportes) esa base (D20). Fuente: [api](../api.md#niveles-de-un-par).

**¿Qué pasa con varias instancias de la API?**
R. Cada una corre su worker y calcula el mismo estado desde PostgreSQL, así que coinciden con diferencia de
una pasada (30 s). Lo que limita las instancias es la base: cada worker suma 3 consultas por pasada, y dos
pools de 10 pasan las 15 conexiones de Supabase. Fuente: [arquitectura](../arquitectura.md#dónde-vive-el-estado).

**¿Por qué la pantalla dice "N personas reportan problemas" y nunca "el banco está caído"?**
R. Porque solo contamos reportes de personas (R4). El artículo 226 de la Ley de Instituciones del Sector
Bancario castiga difundir noticias no confirmadas sobre un banco. Fuente: [propuesta](../propuesta.md), sección 3.

## Frontend (Ivifer Pita)

**¿Por qué un frontend estático?**
R. Son archivos fijos que sirve la CDN de Vercel (`adapter-static`): absorben un pico de lecturas sin
ejecutar código, y la API es el único backend (D3). Fuente: D3 en [decisiones](../decisiones.md).

**¿De dónde saca el estado la pantalla y cuánto puede tardar en actualizarse?**
R. Pide `/api/status` a su mismo origen. Vercel lo reescribe hacia `GET /status` de la API y guarda la
respuesta 10 s, más 10 s servida vieja mientras pide la nueva. Con el intervalo del worker, el estado visible
puede tener hasta unos 50 s, contra una ventana de 15 minutos. Fuente: [datos](../datos.md#la-caché-del-estado-la-cdn-de-vercel), D26.

**¿Qué ve la persona si la API no responde?**
R. El navegador espera hasta 8 s. La pantalla de estado dice «No pudimos cargar el estado. Intenta de
nuevo.» y el formulario, «No pudimos enviar tu reporte. Intenta de nuevo.». Quien ya tenía la página abierta
puede seguir enviando reportes porque llama a la API directamente. Fuente: [arquitectura](../arquitectura.md#si-algo-falla).

**¿Cómo se identifica un dispositivo sin cuenta?**
R. La aplicación crea un UUID v4 una vez con `crypto.randomUUID()`, lo guarda en `localStorage` (clave
`mcb-device-id`) y lo manda en la cabecera `X-Device-Id`. No identifica a una persona y es de mejor esfuerzo:
por eso el límite por IP lo acota. Fuente: [api](../api.md#identificador-del-dispositivo).

**¿Cómo se prueba el frontend?**
R. Con Vitest (el piso de cobertura es 100 %) y con Playwright en Chromium contra el build estático y la
API, en el job `checks` del CI. Fuente: [calidad](../calidad.md), `apps/web/e2e/`.

**¿Cómo llegan los errores del navegador a Sentry?**
R. Con `PUBLIC_SENTRY_DSN`, que se fija al construir en Vercel. Solo se envían errores y promesas rechazadas
sin capturar, sin sesiones ni datos personales. Sin la variable, el navegador no inicializa Sentry.
[PENDIENTE: ver un error provocado en Sentry se cierra con #42.] Fuente: [arquitectura](../arquitectura.md#errores-y-logs).

## Datos y caché (Juan Brillembourg)

**¿Qué tablas hay y cómo se protegen los datos inválidos?**
R. `banks` (10 bancos, lista cerrada) y `reports` (origen, destino, tipo y hora). Las llaves foráneas y el
`check` del tipo hacen que la base rechace un banco o un tipo inexistente aunque la API tenga un error.
Fuente: [datos](../datos.md#tablas).

**¿Cómo se versiona el esquema?**
R. Con SQL plano y node-pg-migrate en `apps/api/migrations` (D18). La herramienta guarda en la tabla
`pgmigrations` cuáles ya corrieron, y `pnpm test` las aplica a la base local antes de las pruebas.
Fuente: D18, [migraciones](../../apps/api/migrations/README.md).

**¿Qué se cachea, dónde y por cuánto tiempo?**
R. La respuesta completa de `GET /status` en la CDN de Vercel: 10 s fresca y 10 s más servida vieja
(`Cache-Control: public, max-age=0, s-maxage=10, stale-while-revalidate=10`). El 503 del arranque lleva
`no-store` para que no se guarde. No se invalida a mano: vence sola. Fuente: [datos](../datos.md#la-caché-del-estado-la-cdn-de-vercel).

**¿Para qué se usa Redis, y por qué no para cachear el estado?**
R. Solo para los contadores de los límites de reportes (con la vida de su ventana). Hasta el 2026-12-09 el
estado también se copiaba en Redis, pero no protegía nada: `GET /status` nunca consulta PostgreSQL, cada
instancia calcula el mismo estado, y cada lectura costaba un viaje a Upstash y un comando de la cuota
(500.000 al mes). El profesor hizo esa pregunta en la defensa (D26). Fuente: D26.

**¿Cómo se cuentan los límites en Redis sin errores de concurrencia?**
R. Un solo script Lua suma, pone la vida en el primer reporte y lee cuánto falta, de forma atómica: una
caída entre sumar y poner la vida no deja una llave sin vencimiento. Si el reporte no se guarda, la API
devuelve la unidad. Fuente: [datos](../datos.md#redis-los-contadores-de-límites), `rate-limiter.ts`.

**¿Qué pasa con los contadores cuando Redis vuelve?**
R. Cada reporte prueba Redis primero, así que los contadores vuelven a Redis apenas responde. Lo que se
contó en memoria durante la caída no se traslada. Fuente: [datos](../datos.md#redis-los-contadores-de-límites), D27.

**¿Hay respaldo y cuánto crecen los datos?**
R. El plan gratuito de Supabase no trae respaldos automáticos ni recuperación a un momento; son de los
planes pagos. El equipo saca un respaldo con `pg_dump` de `banks`, `reports` y `pgmigrations` cada semana,
antes de cada corte o demo y antes de una migración que cambie datos, y lo guarda fuera de Supabase. La
restauración se ensayó en la base local el 2026-12-11: mismas filas, mismos datos y migraciones al día. Si
se pierde la base, se pierden los reportes posteriores al último respaldo. El tiempo de recuperación con los
datos de producción no se midió. [PENDIENTE: cuánto crecen los datos depende de la purga a los 30 días con
los totales por hora (#39).] Fuente: [respaldo](../respaldo.md), [datos](../datos.md#respaldo-y-recuperación).

## Contenedor, CI/CD y despliegue (Oscar Jaramillo)

**¿Qué hace cada etapa del Dockerfile y por qué hay tres?**
R. `base` prepara pnpm; `build` instala todas las dependencias, compila TypeScript y arma `/out` con solo las
de producción; `runtime` parte de cero, copia `/out` y arranca como usuario `node`. La imagen final no
trae el compilador ni las herramientas de prueba. Fuente: [sección 6 del informe](../informe/06-contenedores.md).

**¿Cómo aprovecha la caché de capas de Docker?**
R. Copia el lockfile y los `package.json` antes que el código, e instala las dependencias en esa capa. Si solo
cambia el código, Docker reutiliza la capa de dependencias. Fuente: [contenedor](../contenedor.md#las-etapas-del-dockerfile).

**¿Por qué `HOST=0.0.0.0`?**
R. Dentro de un contenedor, escuchar en `127.0.0.1` solo acepta conexiones del mismo contenedor: ni `docker
run -p` ni Render llegarían a la API. Se comprobó el 2026-10-21. Fuente: [contenedor](../contenedor.md#el-puerto-y-host0000).

**¿Qué comprueba el CI de la imagen?**
R. Que se construye, que no arranca sin `DATABASE_URL` y que con PostgreSQL responde
`{"status":"ok","database":"ok"}` en `/health` en 30 s. Fuente: `.github/workflows/ci.yml`, job `docker`.

**¿Cómo sabe el pipeline que el despliegue funcionó?**
R. El job `deploy` consulta `/health` cada 20 s, hasta 15 minutos, y exige 200 con el `commit` igual al
fusionado. Un 200 solo podría venir de la instancia vieja, porque Render la mantiene hasta que arranca la
nueva. Fuente: D23, [sección 9](../informe/09-ci-cd.md).

**¿Qué pasa si falla un check o falta el secreto del Deploy Hook?**
R. Un PR con `checks`, `docker`, `secrets` o `issue` en rojo no se puede fusionar (la regla aplica también a
administradores y exige la rama al día). Si falta `RENDER_DEPLOY_HOOK_URL`, el job `deploy` falla antes de
llamar a Render y la API de producción sigue con la versión anterior. Fuente: [calidad](../calidad.md), D14, D23.

**¿Cómo se evita que alguien salte los controles?**
R. Los hooks locales se pueden saltar con `--no-verify`, así que cada paso se repite en un job requerido del
CI y una prueba de `tooling/repo-contract` lo comprueba. `main` solo recibe PR con el CI en verde, incluso
de administradores. Fuente: [calidad](../calidad.md).

**¿Qué pruebas tiene el proyecto?**
R. Vitest en la API (contra PostgreSQL y Redis reales) y en el frontend, Playwright en el navegador, pruebas
de contrato del CI y los hooks en `tooling/repo-contract`, y pruebas de mutación semanales sobre
`levels.ts`. La cobertura tiene un piso que solo sube. Fuente: [calidad](../calidad.md).

**¿Por qué Auto-Deploy apagado en Render?**
R. Para que el despliegue salga solo del job `deploy`, después de los checks y con una prueba posterior sobre
el mismo commit. Costo: el secreto del Deploy Hook, y sin él no hay despliegues (D23).

## Observabilidad (Oscar Jaramillo)

**¿Dónde veo los logs de producción?**
R. En los logs del servicio de Render: una línea JSON por evento, con nivel, método, ruta, código de
respuesta y `responseTime`. Fuente: [sección 11 del informe](../informe/11-observabilidad.md#logs).

**¿Qué errores llegan a Sentry y cuáles no?**
R. Llegan los errores de la API que terminan en 5xx y los fallos del proceso, con ruta, método, código y
commit como `release`, y los errores del navegador sin capturar. No llegan los 4xx, ni el cuerpo, las
cabeceras, la IP o el query string, ni los fallos del worker (esos quedan en el log). Fuente: [arquitectura](../arquitectura.md#errores-y-logs).

**¿Cómo sé que la API está viva?**
R. `GET /health` consulta la base y responde 200 o 503. Better Stack lo llama cada 3 minutos (el mínimo del
plan gratuito), mantiene despierto el servicio de Render y publica una página de estado. Fuente: D5,
[arquitectura](../arquitectura.md).
[PENDIENTE: la prueba de que una caída avisa al equipo por correo se cierra con #43.]

**¿Qué métricas tienen?**
R. La API publica `GET /metrics` en el formato de Prometheus, y un tablero de Grafana muestra reportes por
minuto, latencia p95, tasa de errores y de 429, aciertos de caché, atraso del worker y uso del pool
([observabilidad](../observabilidad.md), #44). En producción la ruta exige `METRICS_TOKEN`. Se probó en local.
[PENDIENTE: verlo sobre la API desplegada.]

## IaC (Oscar Jaramillo)

**¿Usan infraestructura como código?**
R. Parcialmente. Están como código el Dockerfile, `compose.yaml`, los workflows, `vercel.json` y las
migraciones. Terraform describe Vercel y Render en `infra/terraform` y adopta lo que ya existe con bloques
`import`. Supabase y Upstash se configuran a mano en sus paneles.
[PENDIENTE: falta el primer `terraform plan` contra la infraestructura real (#63) y Supabase y Upstash (#64).]
Fuente: [sección 13 del informe](../informe/13-infraestructura-como-codigo.md).

## Huecos que el ensayo debe cerrar

Preguntas cuya respuesta no está escrita en el repositorio. Cada una que siga sin respuesta después del
ensayo se abre como issue (ver el [README del ensayo](README.md)).

1. ¿Qué alternativa a PostgreSQL se descartó y por qué? D4 tiene "Descartado" vacío.
2. ¿Cuánto tarda recuperar la base de producción? El ensayo de #40 fue en local; con los datos de producción no se midió.
3. ¿Cuántos reportes por segundo aguanta una instancia? Depende de #45 y #36.
4. ¿Qué hace la API si Turnstile no responde? Depende de #27.
5. ¿Una caída de la API avisa al equipo? Falta la prueba de #43.
6. ¿Qué ve la persona si el worker se atrasa? El aviso a los 3 minutos es #26.
