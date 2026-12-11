# 9. CI/CD

El pipeline vive en GitHub Actions, en [`.github/workflows/`](../../.github/workflows/). Empieza con
un PR hacia `main` y termina con la prueba de la API desplegada en Render. Este texto resume la
sección "CI y despliegue" del [README](../../README.md#ci-y-despliegue) y los controles de
[calidad](../calidad.md).

## Disparadores

| Workflow                                                             | Cuándo corre                                                                                 | Es requerido para fusionar         |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------- |
| [`ci.yml`](../../.github/workflows/ci.yml) (CI)                      | En cada PR y en cada push a `main`                                                           | Sí: `checks`, `docker` y `secrets` |
| [`pr.yml`](../../.github/workflows/pr.yml) (PR)                      | En cada PR, también al editar su descripción (`opened`, `edited`, `synchronize`, `reopened`) | Sí: `issue`                        |
| [`mutation.yml`](../../.github/workflows/mutation.yml) (Mutation)    | Cada lunes 09:00 UTC, en un PR con la etiqueta `mutation` y a mano                           | No                                 |
| [`metrics.yml`](../../.github/workflows/metrics.yml) (Metrics)       | Cada lunes 06:00 UTC y a mano                                                                | No                                 |
| [`dependabot.yml`](../../.github/dependabot.yml) (no es un workflow) | El primer día de cada mes: un PR agrupado para npm y otro para las Actions                   | Sus PR pasan los mismos checks     |

El job `deploy` de `ci.yml` solo corre en un push a `main`, después de `checks`, `docker` y `secrets`.
No corre en un PR, por eso no es un check requerido.

Antes del CI hay tres hooks locales de Husky: `commit-msg` (commitlint), `pre-commit` (lint-staged) y
`pre-push` (typecheck y pruebas de lo que cambió el push). Un hook se puede saltar con `--no-verify`,
así que cada paso se repite en un job requerido del CI y una prueba lo comprueba.

## Etapas

### Checks del PR (`ci.yml`)

El workflow tiene concurrencia por rama: un push nuevo cancela la corrida vieja de la misma rama.

| Job       | Qué hace, en orden                                                                                                                                                                                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checks`  | PostgreSQL 17 y Redis 7 como servicios. `pnpm install --frozen-lockfile`, `pnpm audit:prod`, commitlint (solo en PR), `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm coverage:check`, `pnpm build`, instala Chromium y corre las pruebas de navegador con Playwright |
| `docker`  | Valida `compose.yaml`, construye la imagen de la API, comprueba que no arranca sin `DATABASE_URL` y que con PostgreSQL responde `/health` (ver la sección 6)                                                                                                            |
| `secrets` | gitleaks 8.30.1, con checksum verificado, revisa el diff de cada commit de todas las ramas y tags, y falla si el checkout no trae el historial completo                                                                                                                 |
| `issue`   | (`pr.yml`) Exige `Closes #N` en la descripción del PR, o `[sin-issue]`. El PR de Dependabot pasa sin enlace y lo dice en un aviso                                                                                                                                       |

### Merge

`main` está protegida (D14). Una consulta a la API de GitHub el 2026-12-10 mostró `checks`, `docker`,
`secrets` e `issue` como checks requeridos, la rama al día (`strict`) y la regla aplicada también a los
administradores. Solo entra por PR y con merge commit (D8), que conserva cada commit y su autor. Como el
merge es un push a `main`, `ci.yml` corre otra vez sobre el commit fusionado.

### Despliegue

- **API en Render.** Render tiene Auto-Deploy apagado (D23). Solo el job `deploy` despliega: llama al
  Deploy Hook de Render con el commit fusionado (`curl --fail --max-time 30`). La URL del hook vive en el
  secreto `RENDER_DEPLOY_HOOK_URL` del repositorio, nunca se imprime, y si falta el job falla antes de
  llamar a Render.
- **Prueba posterior.** El mismo job consulta `https://monitor-caidas-bancarias.onrender.com/health`
  cada 20 s, durante 15 minutos como máximo. Pasa solo si la API responde 200 con un `commit` igual al
  commit fusionado, porque Render mantiene la instancia vieja hasta que arranca la nueva y un 200 solo
  podría venir de ella.
- **Un despliegue a la vez.** `deploy` tiene su propia concurrencia: un merge nuevo cancela el despliegue
  anterior. Tiene un tope de 20 minutos y no pide permisos al token de GitHub (`permissions: {}`).
- **Frontend en Vercel.** Vercel despliega `main` en cada push y publica una vista previa por PR. El
  frontend no tiene prueba posterior: Vercel no crea despliegues de GitHub aquí y el sitio estático no dice
  qué commit sirve.
- **Sin reversión automática.** El pipeline no tiene un paso que vuelva a la versión anterior. Si
  `/health` no responde el commit esperado, el job falla y el equipo decide.

Evidencia: la corrida `48616852031` de `main` (2026-12-10) terminó con `checks` en 1 min 34 s,
`docker` en 1 min 7 s, `secrets` en 5 s y `deploy` en 1 min 44 s, todos en verde. La primera corrida
verde de `deploy` fue la `39880815678` (2026-10-23, 81 s).

## Pruebas y controles

| Qué se revisa                           | Cómo                                                                                                                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estilo y complejidad                    | ESLint (complejidad 10, topes de 4 parámetros, 3 niveles y 31 líneas por función) y Prettier                                                                                                                |
| Tipos                                   | `tsc` y `svelte-check` con `pnpm typecheck`                                                                                                                                                                 |
| Pruebas unitarias y de integración      | Vitest en la API (contra PostgreSQL y Redis reales del CI) y en el frontend                                                                                                                                 |
| Cobertura que no baja                   | `thresholds` en [`apps/api/vitest.config.ts`](../../apps/api/vitest.config.ts) y [`apps/web/vite.config.ts`](../../apps/web/vite.config.ts); `pnpm coverage:check` exige subir el piso si la cobertura sube |
| Dos pantallas en un navegador           | Playwright con Chromium contra el build estático y la API                                                                                                                                                   |
| Dependencias sin vulnerabilidades altas | `pnpm audit:prod` con [`audit-allowlist.json`](../../audit-allowlist.json), cada entrada con motivo y vencimiento                                                                                           |
| Ningún secreto en el historial          | gitleaks sobre todos los commits                                                                                                                                                                            |
| Mensajes de commit                      | commitlint, Conventional Commits                                                                                                                                                                            |
| Actions fijadas por SHA                 | Una prueba de contrato exige el SHA completo en cada `uses:`                                                                                                                                                |
| El pipeline no se degrada               | Pruebas de `tooling/repo-contract` leen los workflows y fallan si un job requerido cambia de nombre o se vacía                                                                                              |
| Calidad de las pruebas                  | Stryker muta `apps/api/src/levels.ts` cada semana (`mutation.yml`, no requerido)                                                                                                                            |

Los pisos de cobertura en este commit son, en la API, 98,64 % de sentencias, 99,54 % de ramas, 100 % de
funciones y 98,73 % de líneas, y 100 % en las cuatro métricas del frontend. Cada control, dónde corre y
la corrida que lo vio fallar están en la tabla de [calidad](../calidad.md).

El workflow `Metrics` calcula cada semana métricas del proceso (PR integrados por semana y tiempo de los
issues hasta el merge) y las deja en el resumen del job. Son métricas del equipo, no del servicio.

Fuentes: [README](../../README.md#ci-y-despliegue), [calidad](../calidad.md) y las decisiones D8, D14,
D16, D23 y D24 en [decisiones](../decisiones.md).
