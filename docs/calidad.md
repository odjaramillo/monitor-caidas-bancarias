# Calidad: qué control hace cumplir cada regla

Una regla que solo está escrita depende de que alguien se acuerde. Esta tabla dice, para cada
regla, qué control la hace cumplir, dónde corre y qué error atrapa. También enlaza la prueba de
que el control falla: un control que nunca falla no prueba nada.

- **Fuentes.** Las reglas de "Cómo trabajamos" del [README](../README.md) y los controles de la
  sección 6 de la [propuesta](propuesta.md).
- **Dónde corre.** `hook` es local y se puede saltar con `--no-verify`. Por eso cada hook se
  repite en un job requerido del CI, y una prueba lo comprueba. `CI` es un job que `main` exige
  para fusionar. `GitHub` es la protección de la rama `main`. `CI después del merge` corre en
  cada push a `main`: no bloquea el merge, pero queda en rojo en Actions si falla.
  `semanal` corre fuera del camino del merge: cada lunes, en un PR con la etiqueta `mutation` y a
  mano desde Actions. El estándar de QA lo llama prose-only (advisory): avisa en rojo, pero no
  bloquea nada.
- **Prueba de que falla.** La corrida que vio el control en rojo. Las del 2026-10-20 se hicieron
  en la auditoría de QA y en los PR de cada gate.
- **Si agregas una regla o un control, agrega su fila en el mismo PR.** La prueba del índice fija
  las filas, así que la fila nueva también va en `tooling/repo-contract/calidad-index.test.js`. Si
  la regla está en "Cómo trabajamos", ponle también su marcador y agrega su nombre en `README_RULES`
  del mismo archivo.

## Reglas con control

`tooling/repo-contract/calidad-index.test.js` revisa esta tabla en cada PR. En las columnas
Control y Dónde corre, un texto entre comillas invertidas es una referencia que debe existir: si
tiene `/` o una extensión, es una ruta del repositorio o una Action que usa un workflow; si empieza
con `pnpm`, es un script de un `package.json` o un comando propio de pnpm (`install`, `audit`,
`exec`); y si es un nombre solo en Dónde corre, es un job del CI. Cada fila nombra al menos una
referencia, salvo las que corren en GitHub. Cada regla de "Cómo trabajamos" del README lleva un
marcador `<!-- regla: ... -->` con el texto exacto de su fila en la columna Regla, en esta tabla o
en la de convenciones.

| Regla                                           | Control                                                                                                                         | Dónde corre                                     | Qué error atrapa                                                                            | Prueba de que falla                                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commits con Conventional Commits                | commitlint (`.husky/commit-msg`)                                                                                                | hook y CI (`checks`, en cada PR)                | Un mensaje como `added some stuff`                                                          | 2026-10-20: `added some stuff` da exit 1; `feat(api): accept bank reports` da exit 0                                                                          |
| Un PR por issue con `Closes #N` o `[sin-issue]` | `.github/workflows/pr.yml`                                                                                                      | CI (`issue`)                                    | Un PR que no cierra su issue, por ejemplo con "Cierra #N"                                   | 2026-10-20: el cuerpo `Cierra #5` da exit 1; `Closes #5` da exit 0. 2026-10-22: solo `dependabot[bot]` pasa sin enlace (#46)                                  |
| `main` solo recibe PR con el CI en verde        | Protección de `main`: PR obligatorio, también para admins, y rama al día (`strict`, D14)                                        | GitHub                                          | Un push directo, un merge con el CI en rojo, o dos PR verdes que juntos rompen `main`       | Exige `checks`, `docker`, `secrets` e `issue`, los cuatro solo desde GitHub Actions; no permite force push ni borrar la rama. `strict` aplicado el 2026-10-21 |
| Estilo y formato del código                     | ESLint y Prettier (`lint-staged` en `.husky/pre-commit`)                                                                        | hook y CI (`checks`: `pnpm lint`)               | Código mal formateado o con errores de lint                                                 | 2026-10-20: `const x   =  1` da exit 1 en `prettier --check`                                                                                                  |
| Lo cambiado compila y pasa sus pruebas          | `.husky/pre-push`: `typecheck` y `test` de paquetes cambiados y sus dependientes, no la raíz; para al primer fallo              | hook y CI (`checks`: typecheck y test)          | Un error de tipos o una prueba rota que solo vería el CI                                    | 2026-10-22: un error de tipos en `apps/web` da exit 1 y las pruebas no corren (#112)                                                                          |
| Funciones de complejidad 10 como máximo         | Regla `complexity` en `eslint.config.js`                                                                                        | hook y CI (`checks`: `pnpm lint`)               | Una función difícil de probar                                                               | 2026-10-20: una función con 10 `if` da "complexity of 11" y exit 1                                                                                            |
| `levels.ts` no importa infraestructura          | Regla `no-restricted-imports` en `eslint.config.js`, y `apps/api/src/levels-imports.test.ts` la prueba con un archivo           | hook y CI (`checks`: `pnpm lint` y `pnpm test`) | Un `import` de `pg`, `fastify` o un módulo de I/O de la API en la lógica de niveles         | 2026-10-22: `import pg from 'pg'` en `levels.ts` da exit 1 en `pnpm lint` (#115)                                                                              |
| Las dependencias coinciden con el lockfile      | `pnpm install --frozen-lockfile`                                                                                                | CI (`checks`)                                   | Un `package.json` cambiado sin actualizar `pnpm-lock.yaml`                                  | Sin prueba negativa todavía                                                                                                                                   |
| El código compila con tipos correctos           | `pnpm typecheck` (`tsc` y `svelte-check`)                                                                                       | CI (`checks`)                                   | Un error de tipos                                                                           | 2026-10-20: `layout.test.ts` sin `params` ni `data` dio exit 1 (#70)                                                                                          |
| Las pruebas pasan y existen                     | Vitest en API y frontend; falla si no encuentra pruebas                                                                         | CI (`checks`: `pnpm test`)                      | Una prueba rota, o un proyecto que "pasa" sin ejecutar nada                                 | 2026-10-20: `apps/web` sin archivos de prueba da exit 1 (#78)                                                                                                 |
| La cobertura no baja                            | `thresholds` de Vitest iguales a la última medición, fechada en su config                                                       | CI (`checks`: `pnpm test`)                      | Código nuevo sin pruebas                                                                    | 2026-10-20: quitar `layout.test.ts` da exit 1 en el frontend; una función sin prueba da exit 1 en la API (#70)                                                |
| La aplicación compila                           | `pnpm build`                                                                                                                    | CI (`checks`)                                   | Un build roto antes de llegar a Vercel o Render                                             | Sin prueba negativa todavía                                                                                                                                   |
| La imagen de la API se construye                | `docker/build-push-action`                                                                                                      | CI (`docker`)                                   | Un Dockerfile roto antes de llegar a Render                                                 | Sin prueba negativa todavía                                                                                                                                   |
| La imagen de la API arranca y responde          | Arrancar la imagen con PostgreSQL y exigir `{"status":"ok","database":"ok"}` en `/health`, con `curl --max-time 2`              | CI (`docker`)                                   | Una imagen que no arranca o no responde; un contenedor caído corta la espera                | 2026-10-20: una imagen cuyo `CMD` termina con error da exit 1 en 30 s (#80). 2026-10-22: un contenedor que termina da exit 1 en 1 s (#117)                    |
| `compose.yaml` es válido                        | `docker compose config -q`                                                                                                      | CI (`docker`)                                   | Un `compose.yaml` roto que rompe el entorno local de todos                                  | 2026-10-20: un `compose.yaml` con YAML roto da exit 1 (#80)                                                                                                   |
| Ningún secreto en el repositorio                | gitleaks 8.30.1, con checksum verificado, sobre cada commit de todas las ramas y tags (`.github/workflows/ci.yml`)              | CI (`secrets`)                                  | Un token o una contraseña subidos por error, también en un commit viejo                     | 2026-10-22: un token falso en un commit viejo, tapado por un commit limpio, da "leaks found: 1" y exit 1; un checkout sin historial da exit 1 (#117)          |
| Sin vulnerabilidades altas en producción        | `pnpm audit:prod` (`tooling/repo-contract/audit-gate.js`) lee `pnpm audit --prod --json`; falla si no hay reporte               | CI (`checks`)                                   | Un aviso alto o crítico fuera de la lista, o un registro que no responde                    | 2026-10-22: un aviso alto sin entrada da exit 1; el registro en un puerto cerrado da exit 1 (#117)                                                            |
| `pnpm verify` repite el job `checks`            | Prueba de paridad en `tooling/repo-contract/ci-contract.test.js`                                                                | CI (`checks`: `pnpm test`)                      | Un comando de `checks` que `pnpm verify` no corre, o que corre en otro orden                | 2026-10-22: quitar `pnpm lint` de `verify` da exit 1 (#114)                                                                                                   |
| Los jobs requeridos existen y revisan algo      | Prueba de contrato del CI en `tooling/repo-contract/ci-contract.test.js`                                                        | CI (`checks`: `pnpm test`)                      | Un job requerido renombrado, un gate quitado o un job solo con preparación                  | 2026-10-22: renombrar el job `secrets` da exit 1 (#114); `cancel-in-progress: false` en el CI o en `deploy` da exit 1                                         |
| La tabla nombra controles que existen           | Prueba del índice en `tooling/repo-contract/calidad-index.test.js`                                                              | CI (`checks`: `pnpm test`)                      | Un control renombrado o borrado que la tabla sigue nombrando, o una regla sin fila          | 2026-10-22: borrar una fila, renombrar una ruta o quitar un marcador del README da exit 1 (#116)                                                              |
| Las dos pantallas funcionan en un navegador     | Playwright con Chromium (`apps/web/e2e`) contra el build estático y la API                                                      | CI (`checks`: test:e2e)                         | Un fallo que solo se ve en el navegador, como el de #103                                    | 2026-10-22: sin el arreglo de #103, la prueba del JavaScript tardío da exit 1; `->` en vez de `→` en los pares da exit 1 (#111)                               |
| Los hooks no pierden pasos y el CI los repite   | Prueba de los hooks en `tooling/repo-contract/hooks-contract.test.js`                                                           | CI (`checks`: `pnpm test`)                      | Un hook borrado, un paso quitado o un paso que ningún job requerido repite                  | 2026-10-22: quitar `test` de `.husky/pre-push` da exit 1 (#112)                                                                                               |
| Un despliegue en verde responde                 | Job `deploy` de `.github/workflows/ci.yml`: Deploy Hook de Render con el commit fusionado y `/health` con ese commit            | CI después del merge (`deploy`)                 | Un despliegue que no arranca o deja la versión anterior; un Deploy Hook que falta           | 2026-10-22: secreto vacío, hook en un puerto cerrado o con 401, y otro `commit` dan exit distinto de 0. Primera corrida verde: 39880815678 (2026-10-23, 81 s) |
| Un aviso aceptado tiene motivo y vence          | Entrada en `audit-allowlist.json` con `id`, `reason` y `expires`, revisada por `tooling/repo-contract/audit-gate.js`            | CI (`checks`: `pnpm audit:prod`)                | Un aviso aceptado para siempre, o una entrada sin motivo                                    | 2026-10-22: una entrada vencida da exit 1, también si ningún aviso la usa; una fecha inválida da exit 1 (#117)                                                |
| Las Actions están fijadas por SHA               | Prueba de contrato en `tooling/repo-contract/ci-contract.test.js`: cada `uses:` lleva el SHA completo y su tag                  | CI (`checks`: `pnpm test`)                      | Un tag movido que cambia el código de una Action sin cambiar el workflow                    | 2026-10-22: `actions/checkout@v7` en vez del SHA da exit 1 (#117)                                                                                             |
| Ninguna prueba enfocada, pendiente o con espera | Regla `no-restricted-syntax` en `eslint.config.js`; `allowOnly` y `forbidOnly` en CI                                            | hook y CI (`checks`: `pnpm lint`)               | Un `.only` que deja fuera las demás pruebas, un `.todo` o una espera fija                   | 2026-10-22: `it.only`, `it.todo` o una espera con `setTimeout` en `levels.test.ts` dan exit 1 en `pnpm lint` (#118)                                           |
| Un `.skip` lleva su issue y su vencimiento      | Escaneo de `tooling/repo-contract/test-hygiene.js`: `// skip: #N until AAAA-MM-DD` en la línea anterior                         | CI (`checks`: `pnpm test`)                      | Un `.skip` sin issue ni fecha, o vencido, que saca una prueba del conteo sin aviso          | 2026-10-22: un `.skip` sin marca, o con fecha pasada, en `levels.test.ts` da exit 1 en las pruebas de `tooling/repo-contract` (#118)                          |
| Cada paquete del workspace tiene script `test`  | Prueba en `tooling/repo-contract/test-hygiene.test.js`; `pnpm test` corre repo-contract con --dir                               | CI (`checks`: `pnpm test`)                      | Un paquete sin pruebas que `pnpm -r test` salta sin aviso                                   | 2026-10-22: quitar el script `test` de `apps/web/package.json` o de `tooling/repo-contract/package.json` da exit 1 (#118)                                     |
| Dependabot propone actualizaciones cada mes     | `.github/dependabot.yml` (mensual, un grupo por ecosistema), fijado por `tooling/repo-contract/dependabot.test.js`              | CI (`checks`: `pnpm test`)                      | Un `dependabot.yml` borrado, semanal o sin grupo, que deja de abrir un PR al mes            | 2026-10-22: `interval: weekly` o un grupo sin `*` da exit 1; el archivo pasa el esquema de SchemaStore (#46)                                                  |
| Topes de parámetros, anidamiento y largo        | `max-params` 4, `max-depth` 3 y `max-lines-per-function` 31 en `eslint.config.js`, sobre el p95 medido                          | hook y CI (`checks`: `pnpm lint`)               | Una función nueva con 5 parámetros, 4 niveles de bloques o más de 31 líneas                 | 2026-10-22: un parámetro, un nivel o una línea más que el tope en `levels.ts` da exit 1 en `pnpm lint`; justo en el tope da exit 0 (#120)                     |
| Las excepciones a los topes solo bajan          | `tooling/repo-contract/function-shape.test.js` fija la lista; `reportUnusedDisableDirectives` en `eslint.config.js`             | CI (`checks`: `pnpm test` y `pnpm lint`)        | Un `eslint-disable` nuevo de un tope, uno sin su issue, o uno que ya no oculta nada         | 2026-10-22: un `eslint-disable` de más o de menos da exit 1 en las pruebas; uno que no oculta un error da exit 1 en `pnpm lint` (#120)                        |
| La API lee el entorno solo en `loadConfig`      | Regla `no-restricted-syntax` en `eslint.config.js`: process.env solo en `apps/api/src/config.ts` y en los dos puntos de entrada | hook y CI (`checks`: `pnpm lint`)               | Una ruta o un módulo que lee una variable sin validarla                                     | 2026-12-07: un `process.env.X` en un módulo de la API da exit 1 en `pnpm lint` (#113)                                                                         |
| Un solo módulo es dueño del SQL de `reports`    | Regla `no-restricted-syntax` en `eslint.config.js`: SQL sobre `reports` solo en `apps/api/src/reports-repository.ts`            | hook y CI (`checks`: `pnpm lint`)               | Una consulta sobre `reports` fuera del módulo: un cambio de columna tocaría varios archivos | 2026-12-07: `select 1 from reports` fuera del módulo da exit 1 en `pnpm lint`; `from reports_archive` da exit 0 (#149)                                        |
| El piso de cobertura sube con la cobertura      | `pnpm coverage:check` (`tooling/repo-contract/coverage-ratchet.js`); `pnpm coverage:ratchet` escribe el piso nuevo              | CI (`checks`: `pnpm coverage:check`)            | Un PR que sube la cobertura y deja el piso viejo, que luego deja bajarla sin aviso          | 2026-10-22: 0,11 puntos sobre el piso da exit 1, 0,1 da exit 0; sin resumen da exit 1; bajo el piso, `pnpm test` da exit 1 (#120)                             |
| Las métricas solo leen y no bloquean            | Prueba en `tooling/repo-contract/metrics-workflow.test.js` sobre `.github/workflows/metrics.yml`                                | CI (`checks`: `pnpm test`)                      | Un workflow de métricas que pide escritura, hace `git push` o corre en cada PR              | 2026-10-22: `contents: write` o un paso `git push` en `.github/workflows/metrics.yml` da exit 1 (#121)                                                        |
| Las pruebas de `levels.ts` detectan mutantes    | Stryker sobre `apps/api/src/levels.ts`, umbral `break` de `apps/api/mutation-baseline.json`                                     | `mutation`, semanal: prose-only (advisory)      | Una línea que las pruebas ejecutan pero no comprueban; el puntaje baja del medido           | 2026-10-22: sin la prueba de un reporte fechado en `now`, el puntaje baja a 98,78, bajo el `break` de 100, y da exit 1 (#119)                                 |

## Medición de la forma de las funciones

`pnpm measure:functions` corre `tooling/repo-contract/function-shape.js`. El script corre las
reglas `max-params`, `max-depth` y `max-lines-per-function` de ESLint con tope 0 y guarda el número
que cada una reporta. Así cuenta lo mismo que los topes, con los mismos parsers de TypeScript y de
Svelte. Mide el código de producción de `apps/*/src`: archivos `.ts` y componentes `.svelte`, con su
`<script>` y las funciones del template. No mide las pruebas (`*.test.ts`) ni los helpers de
`apps/api/src/testing`, y los topes tampoco los cubren: un `describe` es largo a propósito. Las
líneas no cuentan las vacías ni las de comentario. El p95 es el valor más chico con el 95 % de las
funciones en él o por debajo.

| Métrica            | p95 | Máximo | Tope | Funciones sobre el tope |
| ------------------ | --- | ------ | ---- | ----------------------- |
| Parámetros         | 3   | 4      | 4    | 0                       |
| Niveles de bloques | 2   | 2      | 3    | 0                       |
| Líneas por función | 30  | 61     | 31   | 0                       |

Medido el 2026-10-22 en el commit 831a782: 76 funciones en 23 archivos. Cada tope es el p95 más 1.
Tres funciones quedaron sobre el tope de líneas en esa medición: `createStatusWorker` (61) y su
función interna `pass` (36) en `apps/api/src/status-worker.ts`, y `seedDemoCommand` (36) en
`apps/api/src/demo-seed.ts`. Cada una llevaba un `eslint-disable-next-line` con su issue de
seguimiento. Se partieron en #135, y la lista que fija la prueba quedó vacía: ninguna función
supera un tope. Un `eslint-disable` nuevo de un tope necesita su razón en el PR. No subas un tope
para que el lint pase: divide la función.
Para cambiar un tope, mide otra vez y actualiza esta tabla en el mismo PR.

## Comandos del CI que `pnpm verify` no corre

`pnpm verify` corre los comandos del job `checks` en el mismo orden. Las pruebas de la API necesitan
el PostgreSQL de `docker compose up -d`. La prueba de paridad falla si los dos listados se separan,
salvo en estos comandos:

| Comando del CI                                                   | Por qué no corre en local                                                                                                                                                                    |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm exec commitlint`                                           | Revisa los commits del PR entre dos SHA que solo trae el evento del PR. En local, `.husky/commit-msg` revisa cada commit                                                                     |
| `pnpm --filter web exec playwright install --with-deps chromium` | Instala Chromium y paquetes del sistema con permisos de administrador. En local se instala una vez: `pnpm --filter web exec playwright install chromium`                                     |
| `pnpm --filter web test:e2e`                                     | Deja reportes reales en la base, y esos reportes hacen fallar las pruebas de la API durante 15 minutos. En local se corre aparte, con la base `mcb_e2e` del README                           |
| Paso `Install the pinned d2`                                     | Descarga `d2` de la release de GitHub con la versión y el SHA-256 de `tooling/repo-contract/d2.json`. Es un paso del runner de Linux amd64. En local se instala una vez, como dice el README |
| `pnpm diagramas:check`                                           | Exige la `d2` que fija `d2.json`, y el equipo no la tiene instalada. En local corre `pnpm diagramas`, que genera los SVG con esa misma `d2`                                                  |

`pnpm verify` tampoco corre los jobs `docker`, `secrets`, `issue`, `deploy` y `mutation`, porque no son
parte de `checks`. `issue` lee la descripción del PR, que solo existe en GitHub. `deploy` despliega producción
y solo corre en GitHub.

Tampoco corre la prueba de carga de k6 ([Prueba de carga](carga.md)): escribe miles de reportes y dura
10 minutos, así que se corre a mano contra una pila local. No es un control de una regla. Las pruebas
de sus funciones puras corren con `node --test tooling/k6/support.test.js`.

## Reglas sin control: convenciones aceptadas

Estas reglas no tienen un control automático. El equipo las acepta como convención: cada una se
revisa a mano en el PR, y agregar un control costaría más que el error que atrapa a esta altura
del semestre.

| Regla                                                                             | Por qué queda como convención                                                                       | Cómo se revisa                                               |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Todo empieza en un issue con la plantilla, su requisito y criterios de aceptación | El check `issue` ya exige que el PR enlace un issue; el contenido del issue es juicio, no sintaxis  | Quien revisa el PR abre el issue enlazado                    |
| Una rama por issue con el formato `<usuario>/<numero>-<tema>`                     | Un nombre de rama distinto no rompe nada; el enlace al issue ya lo exige el check `issue`           | Quien revisa el PR mira el nombre de la rama                 |
| Si el PR cumple un requisito, actualiza `docs/requisitos.md`                      | Decidir si un PR cumple un requisito es juicio, no sintaxis                                         | Quien revisa el PR compara el issue con `docs/requisitos.md` |
| Cada integrante usa su propia identidad de Git                                    | Git acepta cualquier nombre y correo; solo la firma de commits lo comprobaría, y el equipo no firma | `git shortlog -sn` antes de cada corte                       |
| El tamaño del PR                                                                  | D15: sin límite automático                                                                          | Quien revisa el PR                                           |
| Docs, issues y PR en español; código y commits en inglés                          | D9. El idioma de un texto es juicio, no sintaxis                                                    | Quien revisa el PR                                           |

## Métricas del proceso

`.github/workflows/metrics.yml` calcula cada lunes, o a pedido, cuánto tarda un issue en llegar a
`main` y cuántos PR se integran por semana. Lee el tracker con `gh api graphql` y nunca escribe en
el repositorio. Las métricas no son un control: no rechazan nada y nunca hacen fallar un build. No
tienen metas. La fila "Las métricas solo leen y no bloquean" de la tabla de arriba es el control
del workflow, no de los números.

- **Cómo se enlaza un PR con su issue.** Por las referencias de cierre del PR
  (`closingIssuesReferences`): el `Closes #N` de la descripción o el enlace hecho a mano en GitHub.
  Solo cuentan los issues de este repositorio y los PR integrados en `main`.
- **Lead time.** Días desde que se abre el issue hasta el merge del primer PR que lo cierra. Un
  issue cuenta una sola vez, en la semana de ese merge.
- **PR sin issue.** Un PR con `[sin-issue]` o de Dependabot cuenta como PR integrado, pero no da
  lead time.
- **Mediana y p85.** Interpolan entre los dos valores más cercanos. La semana actual sale marcada
  como `(in progress)`.

Si una corrida falla, por ejemplo porque la API de GitHub no responde, queda en rojo en Actions.
No bloquea ningún PR ni ningún merge.
