# 15. Problemas y decisiones

Esta sección cuenta lo que salió mal, lo que se descartó y lo que el equipo aprendió. Las decisiones de arquitectura viven en [`decisiones.md`](../decisiones.md). Al 2026-12-11 el registro tiene 31 (D1 a D31): 28 vigentes, D4 y D12 reemplazadas, y D21 reemplazada en parte por D26. Aquí van los incidentes y las dificultades, cada uno con su issue o PR. Lo que nadie comprobó lleva `[PENDIENTE]`.

## Incidentes

### La API de producción no respondía a `/health` ([#156](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/156))

El 2026-12-07 el job `deploy` de `main` falló. Sondeó `/health` cada 60 s durante 900 s y no recibió un solo byte. Los logs de Render mostraron que el proceso sí arrancaba y que `GET /health` respondía 503 en unos 500 ms, porque la consulta a PostgreSQL fallaba con el error `tenant/user ... not found` del pooler de Supabase. Render agotaba el tiempo de su comprobación interna y la versión nueva nunca recibía tráfico.

La causa fue un proyecto de Supabase pausado, probablemente por inactividad. Se restauró el proyecto, el job se relanzó en verde y `/health` respondió 200 con el commit de `main`. El issue se cerró el 2026-12-08. El diagnóstico tuvo dos errores que el propio issue corrige: primero se sospechó de un servicio suspendido y después se descartó un proyecto pausado por el tipo de error.

- El último despliegue exitoso era del 2026-10-29, y los dos merges fallidos eran los primeros con `deploy` desde entonces. El monitor de Better Stack se configuró el 2026-12-09, después del incidente ([#43](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/43)).
- `/health` consulta la base, así que el monitor cada 3 minutos también la mantiene activa. [`respaldo.md`](../respaldo.md#qué-ofrece-supabase-en-el-plan-gratuito) dice que no está verificado que eso evite una pausa. [PENDIENTE: comprobar que el proyecto no se pausa de nuevo; solo lo muestra el paso del tiempo, y lo ve quien tiene acceso al panel de Supabase.]
- El job `deploy` exige un 200 con el commit desplegado ([PR #125](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/125)), y por eso falló en vez de dar por bueno un despliegue que no recibía tráfico. La [sección 9](09-ci-cd.md) lo describe.

### El primer `terraform plan` real mostró diferencias con producción ([#63](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/63), [PR #176](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/176))

El 2026-12-10 el plan dio 2 por importar, 1 por agregar, 2 por cambiar y 0 por destruir. Los cambios eran diferencias reales entre los módulos y la plataforma. Según el [PR #176](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/176), sin declarar `METRICS_TOKEN` y `TURNSTILE_SECRET_KEY`, que el servicio de Render ya tenía, un `apply` los habría borrado y apagado el token de métricas y Turnstile. Los módulos se corrigieron y el segundo plan solo mostró los `import`, las variables de Vercel por crear y la marca de sensible de `env_vars` ([sección 13](13-infraestructura-como-codigo.md)).

Nada se aplicó. [PENDIENTE: un primer `apply`, que corre la persona con las credenciales de las plataformas; y Supabase y Upstash con Terraform ([#64](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/64)).]

### Con Redis sin responder, los reportes pasaban sin límite ([#38](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/38), [PR #164](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/164))

Antes del [PR #164](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/164), si Redis no respondía, `POST /reports` aceptaba todos los reportes sin ningún límite. Ahora cada instancia cuenta los límites en su memoria, con un máximo por IP más bajo (`RATE_LIMIT_FALLBACK_IP_MAX`, 10 por defecto). La decisión es D27. El costo está en el propio registro: sin Redis, el límite por IP de todo el sistema se multiplica por el número de instancias.

### Las pruebas podían escribir en la base de producción ([#93](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/93), [PR #94](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/94))

La revisión de una pila de PR señaló que `pnpm test` usaba cualquier `DATABASE_URL` exportada en la terminal, le aplicaba las migraciones y escribía en ella. Con la URL del pooler de Supabase exportada, las pruebas habrían ido a producción. El issue describe el riesgo y no dice que haya escrito datos. El [PR #94](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/94) hace que las pruebas se nieguen a correr contra una base que no sea local, con un mensaje que no muestra la URL ([`database.ts`](../../apps/api/src/testing/database.ts)).

## Redis: tres funciones y una salida pendiente

Redis entró con tres funciones y perdió dos. La secuencia está en [`decisiones.md`](../decisiones.md):

1. D4 (2026-10-06): Redis en Upstash para el stream de reportes, la caché y los límites.
2. D21 (2026-10-22, [PR #110](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/110)): sin stream. El stream cambia el contrato de `POST /reports` (el `201` pierde el `id`), pide Redis en el CI, puede duplicar reportes si el worker falla a mitad de un lote y agota la cuota gratuita de Upstash (500.000 comandos al mes) en la prueba de carga. Los issues [#31](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/31) y [#34](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/34) se cerraron como no planeados.
3. D26 (2026-12-09, [PR #158](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/158)): sin copia del estado en Redis. El profesor preguntó en la defensa si la caché de Redis hacía falta. No hacía falta: `GET /status` ya respondía desde memoria y nunca consulta PostgreSQL, y cada lectura de Redis costaba un viaje a Upstash y un comando de la cuota. La caché que sí quita carga es la CDN de Vercel. La copia en Redis se había implementado en el [PR #151](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/151).

El código usa Redis solo para los contadores de los límites, y según el issue [#178](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/178) la API de producción no lo usa: `REDIS_URL` no está definida en Render. [PENDIENTE: comprobarlo en el panel de Render; lo ve quien tiene acceso.]

Se decidió quitarlo del todo el 2026-12-11, pero **no está hecho**. El [#178](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/178) sigue abierto, el código de Redis sigue en [`apps/api/src/config.ts`](../../apps/api/src/config.ts) y [`apps/api/src/rate-limiter.ts`](../../apps/api/src/rate-limiter.ts), y [`compose.yaml`](../../compose.yaml) todavía levanta un Redis local. [PENDIENTE: la decisión de quitarlo no está en `decisiones.md`; se registra al integrar #178.]

## Dificultades

- **Los planes gratuitos moldearon el diseño.** Render no tiene plan gratuito para workers ni cron, así que API y worker comparten proceso (D1). El servicio gratuito despierto usa unas 744 de las 750 horas del mes, y un segundo servicio no cabe (D5). El plan gratis de Better Stack no baja de 3 minutos, y el monitor, que se pensó cada 30 s, quedó cada 3 (D5, [#43](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/43)). El plan gratuito de Supabase no respalda la base: el equipo saca el respaldo con `pg_dump`, y restaurarlo se ensayó en una base local el 2026-12-11 ([`respaldo.md`](../respaldo.md)).
- **Una herramienta de calidad no funcionaba con la versión de Vitest.** `@stryker-mutator/vitest-runner` 10.0.0 no corre ninguna prueba con Vitest 5 y daba 1,22 % de mutantes muertos. Se usó el runner `command` de `@stryker-mutator/core`, sin dependencias nuevas, y se midió el umbral antes de exigirlo (D25, [#119](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/119), [PR #137](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/137)). Una prueba nueva mató el último mutante y el umbral subió a 100 ([PR #139](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/139)).
- **El hook `pre-push` fallaba.** Cuando un push cambiaba archivos de la raíz y de un paquete, el paquete raíz volvía a correr todas las pruebas en paralelo y Vitest abortaba porque el directorio de cobertura ya estaba en uso. El [PR #129](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/129) excluye el paquete raíz de la selección ([`.husky/pre-push`](../../.husky/pre-push), [#128](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/128)).
- **Medir la carga localmente fue ruidoso.** Una corrida de k6 falló por un freno de unos 6 s que nadie pudo atribuir a la API, a k6 o a la máquina; repetida con la máquina en calma, pasó. Por eso la tabla de [`carga.md`](../carga.md#resultados) registra la carga de la máquina de cada corrida. Con 0,1 CPU, el límite que se toma como el plan gratuito de Render, la API se satura antes del pico y fallan 5 de 6 grupos de umbrales.
- **La caché de la CDN dependía de un ajuste fuera del código.** Vercel solo lee `vercel.json` desde el _Root Directory_ del proyecto, y el repositorio no registraba cuál era. Se comprobó en producción que dos peticiones seguidas a `/api/status` dan `x-vercel-cache: MISS` y luego `HIT` (2026-12-09 y 2026-12-10), y el [PR #183](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/183) anotó el directorio, `apps/web`, en [`arquitectura.md`](../arquitectura.md). El [#157](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/157) sigue abierto: falta definir `PUBLIC_STATUS_URL` en Preview y probar una vista previa. [PENDIENTE: ambos pasos son acciones en el panel de Vercel.]
- **Turnstile está en el código y nadie lo probó de punta a punta en producción.** El widget solo funciona en el dominio registrado en Cloudflare, así que la clave pública va solo en Production ([PR #175](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/175)). Sin `TURNSTILE_SECRET_KEY` la API no verifica nada ([`seguridad.md`](../seguridad.md#lo-que-no-cubre)). [PENDIENTE: activar el widget con sus claves en Render y Vercel y probar un reporte real; lo hace quien tiene acceso a Cloudflare.]

## Alternativas descartadas

| Alternativa                                         | Por qué se descartó                                                                                         | Fuente                                                                                                                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Microservicios y Kubernetes                         | El enunciado no da puntos por ellos (p. 8)                                                                  | D1 en [decisiones](../decisiones.md)                                                                                                                    |
| Azure for Students, Render Starter, créditos de AWS | Azure no aceptó el correo de la UCAB (2026-10-21); Starter cuesta $7/mes; AWS pide tarjeta internacional    | D5, [#53](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/53), [PR #84](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/84) |
| Stream de Redis para los reportes                   | Cambia el contrato, puede duplicar reportes y agota la cuota de Upstash                                     | D21, [PR #110](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/110)                                                                        |
| Copia del estado en Redis                           | `GET /status` ya respondía desde memoria; cada lectura costaba un comando de la cuota                       | D26, [PR #158](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/158)                                                                        |
| Alertas por Telegram                                | El enunciado no las pide y sería un servicio externo más que defender                                       | D11, [#35](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/35)                                                                           |
| Sondas a las webs de los bancos                     | No caben en las horas gratis de Render y la prueba previa desde una IP de EE. UU. no se corrió              | D22, [#51](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/51)                                                                           |
| Codecov                                             | Otro servicio externo, otra cuenta y un token; se usa un piso de cobertura en Vitest                        | D12 reemplazada por D16, [PR #77](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/77)                                                      |
| Auto-Deploy de Render con `workflow_run`            | Una prueba posterior puede bloquear el Auto-Deploy; se despliega con el Deploy Hook desde el job `deploy`   | D23, [PR #125](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/125)                                                                        |
| HCP Terraform y un bucket compatible con S3         | Piden otra cuenta y otra credencial, y dejan los secretos en un tercero; el estado vive en un archivo local | D28                                                                                                                                                     |
| `prom-client` para `/metrics`                       | Suma una dependencia y un recolector que no hace falta; el formato se escribió a mano                       | D30, [PR #171](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/171)                                                                        |
| Token de Turnstile en una cabecera                  | Cambia `allowedHeaders` de CORS; va en el cuerpo de `POST /reports`                                         | D29, [PR #173](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/173)                                                                        |

## Aprendizajes

- Un monitor se activa antes del primer despliegue, no después del primer fallo ([#156](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/156), [#43](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/43)).
- Un `plan` sin `apply` basta para encontrar diferencias entre el código y la plataforma, y cuesta poco ([PR #176](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/176)).
- Un 200 de `/health` no prueba el despliegue nuevo, porque Render mantiene la instancia vieja hasta que arranca la nueva. El job compara el commit ([PR #125](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/125)).
- Una pieza se justifica con una medición o un argumento verificable. La copia en Redis se quitó cuando se vio que `GET /status` respondía desde memoria sin consultar la base (D26).
- Un control nuevo se mide antes de exigirlo (D25), y una corrida local se registra con la carga de la máquina ([`carga.md`](../carga.md#resultados)).
- Los límites de un plan gratuito son requisitos de diseño. Pausa, suspensión por inactividad y cuotas se documentan al elegir la plataforma ([`respaldo.md`](../respaldo.md), D5).
- Las pruebas no deben poder apuntar a una base remota ([PR #94](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/94)).

## Aportes individuales

[PENDIENTE: un párrafo de cada integrante, con su propio commit. Lo escribe cada integrante en su rama; esta sección no firma párrafos por nadie.]

Fuentes: [decisiones](../decisiones.md), [requisitos](../requisitos.md) (E16, E18), [escalabilidad](../escalabilidad.md), [carga](../carga.md), [respaldo](../respaldo.md), [seguridad](../seguridad.md) y los issues y PR enlazados.
