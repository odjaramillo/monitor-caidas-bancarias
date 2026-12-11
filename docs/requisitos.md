# Requisitos

Este registro conecta cada requisito con su fuente, su corte y el issue que lo cubre.
Es la única fuente del estado de un requisito: los issues no llevan labels de estado.

- **Fuentes.** `E#` sale del enunciado del profesor
  ([`enunciado/enunciado-proyecto-nube-ucab.pdf`](enunciado/enunciado-proyecto-nube-ucab.pdf));
  la columna Fuente da la página. `R#` sale de la [propuesta del equipo](propuesta.md).
- **Estado.** `pendiente`, `parcial` o `hecho`. Un requisito pasa a `hecho` cuando se fusiona
  el PR que lo cumple y la evidencia está enlazada.
- **Si el enunciado y este archivo no coinciden, gana el enunciado.** Corrige este archivo en un PR.

## Requisitos del enunciado

| ID  | Requisito                                                                                                          | Fuente     | Corte | Issues                                        | Estado    |
| --- | ------------------------------------------------------------------------------------------------------------------ | ---------- | ----- | --------------------------------------------- | --------- |
| E1  | Repositorio GitHub con historial activo, README, `.gitignore` y `.env.example`                                     | p. 3, p. 5 | 1     | #2, #68                                       | parcial   |
| E2  | URL pública funcional durante las revisiones; nada que dependa de localhost                                        | p. 3, p. 5 | 1     | #3, #8, #22, #68                              | parcial   |
| E3  | Diagrama de arquitectura con frontend, backend/API, persistencia, caché y servicios externos, actualizado          | p. 3, p. 5 | 1, 2  | #10, #47, #58                                 | parcial   |
| E4  | Problema, usuarios objetivo y alcance del MVP                                                                      | p. 5       | 1     | #11, #50, #52, #56                            | parcial   |
| E5  | Aplicación básica funcional: flujo frontend → backend/API → persistencia                                           | p. 5       | 1     | #4, #5, #7, #12, #15, #16, #19, #20, #21, #54 | hecho     |
| E6  | Docker en un componente clave, con explicación de imagen, contenedor, puertos, variables y ejecución               | p. 3, p. 5 | 1     | #8, #9, #19, #60                              | hecho     |
| E7  | Modelos de servicio cloud identificados y justificados                                                             | p. 5       | 1     | #10, #58                                      | parcial   |
| E8  | Base de datos administrada en la nube, adaptada al caso de uso y operativa en producción                           | p. 3, p. 5 | 1, 2  | #3, #4, #20, #39, #40, #59                    | parcial   |
| E9  | Caché implementada o justificación técnica de no usarla                                                            | p. 5       | 2     | #37, #157, D26, #59                           | hecho     |
| E10 | CI/CD o automatización equivalente funcionando                                                                     | p. 3, p. 5 | 2     | #28, #41, #46, #60, #70, #71                  | hecho     |
| E11 | Secretos fuera del código; ninguna credencial en el repositorio                                                    | p. 3, p. 8 | 1     | #3, #20, #71, #117                            | hecho     |
| E12 | Logs, monitoreo de errores y estado del servicio visibles                                                          | p. 3, p. 5 | 2     | #42, #43, #44, #60                            | parcial   |
| E13 | Medidas mínimas de seguridad                                                                                       | p. 5       | 2     | #27, #30, #32, #46, #57, #70                  | parcial   |
| E14 | Análisis de cuellos de botella y propuesta ante demanda masiva                                                     | p. 3, p. 5 | 2     | #36, #39, #45, #58                            | parcial   |
| E15 | Infraestructura como código (opcional, bonificación)                                                               | p. 3       | Final | #60, #63, #64                                 | parcial   |
| E16 | Informe técnico final en PDF con las 16 secciones mínimas                                                          | p. 6       | Final | #55, #56, #57, #58, #59, #60, #61, #62, #68   | pendiente |
| E17 | Demostración en vivo sobre la versión desplegada y defensa de 20 minutos                                           | p. 7       | Final | #13, #48, #65, #66, #67, #68                  | pendiente |
| E18 | Participación verificable de todos: historial, revisiones y respuestas individuales (60 % equipo, 40 % individual) | p. 5, p. 7 | Todos | #2, #13, #48, #50, #61, #67, #68              | parcial   |

Evidencia de lo que ya está `parcial` o `hecho`:

- **E1.** README, `.gitignore` y `.env.example` existen, y los cinco integrantes tienen commits fusionados (#2).
  Falta revisarlo con el checklist de la entrega final (#68).
- **E2.** El frontend está en https://monitor-caidas-bancarias.vercel.app y la API en
  https://monitor-caidas-bancarias.onrender.com (README, #8, #22). El 22-10-2026 un reporte enviado desde un teléfono
  apareció en la pantalla de estado. Falta el checklist de la entrega final (#68).
- **E3.** [`arquitectura.md`](arquitectura.md) tiene el diagrama con frontend, API, persistencia, caché y servicios
  externos, y cómo se comunica cada componente (#10). Se actualizó para el Corte 2, con los componentes nuevos y qué pasa si cae cada uno (#47). Falta llevarlo al informe (#58).
- **E4.** [`propuesta.md`](propuesta.md) presenta el problema, los usuarios objetivo y el alcance del MVP (#11), y el
  equipo la aprobó (#50). Sus datos tienen fuente (#52). Falta llevarlo al informe (#56).
- **E5.** La persistencia existe: las tablas `banks` y `reports` salen de una migración versionada, y la
  semilla carga los 10 bancos del MVP ([`datos.md`](datos.md), #4). El formulario envía el reporte a
  `POST /reports` (#16), la API lo guarda en PostgreSQL (#5), el worker recalcula el estado de cada par cada
  30 segundos (#21) y la pantalla de estado lo muestra con `GET /status` (#7). El PR del formulario (#103) lo
  probó de punta a punta contra PostgreSQL local. La URL pública es E2.
- **E6.** `apps/api/Dockerfile` existe; el CI construye la imagen, la arranca y exige que `/health` responda
  (#80). `compose.yaml` levanta PostgreSQL y Redis en local (#19, #54). [`contenedor.md`](contenedor.md) explica la imagen, el contenedor, el puerto, las variables y la ejecución (#9). Render corre esa imagen en producción (#8). La sección 6 del [informe](informe/06-contenedores.md) lo resume (#60).
- **E7.** [`arquitectura.md`](arquitectura.md) da el modelo de servicio de cada pieza (PaaS, DBaaS, SaaS) y por qué
  (#10). Falta llevarlo al informe (#58).
- **E8.** El esquema está adaptado al caso de uso: llaves foráneas a los bancos, tipos de falla cerrados e
  índice para la ventana de 15 minutos ([`datos.md`](datos.md), #4). La migración corre en Supabase y la API la usa en
  producción desde el 22-10-2026 (#8). El plan gratuito de Supabase no respalda la base, así que el equipo saca un
  respaldo con `pg_dump`; restaurarlo se ensayó en una base local el 2026-12-11, con las mismas filas, los mismos
  datos y las migraciones al día ([`respaldo.md`](respaldo.md), #40). La tabla de reportes se parte por mes, guarda 30 días y
  deja los totales por hora para la línea base (#39, [`datos.md`](datos.md#retención-30-días-de-reportes-totales-por-hora-para-siempre)).
  Falta llevarlo al informe (#59).
- **E9.** La caché del estado es la CDN de Vercel, y D26 explica por qué no es Redis. La pantalla pide `/api/status`,
  que [`apps/web/vercel.json`](../apps/web/vercel.json) reescribe hacia `GET /status` de la API, y la API responde
  `Cache-Control: public, max-age=0, s-maxage=10, stale-while-revalidate=10` (`STATUS_CACHE_CONTROL` en
  `apps/api/src/app.ts`; el 503 lleva `no-store`). [`datos.md`](datos.md#la-caché-del-estado-la-cdn-de-vercel) dice
  qué se guarda, cuánto vive, qué cuesta (hasta unos 50 s de atraso) y por qué se quitó la copia en Redis (#37, D26).
  Redis queda solo para los contadores de límites (#30). Se comprobó en producción: dos peticiones seguidas a
  `https://monitor-caidas-bancarias.vercel.app/api/status` dieron `x-vercel-cache: MISS` y luego `HIT`, el 2026-12-09
  y otra vez el 2026-12-10 (#157). Ninguna prueba de carga midió la CDN ([`carga.md`](carga.md)). #157 sigue abierto
  por la variable `PUBLIC_STATUS_URL` en Preview y la comprobación en una vista previa. La sección 8 del
  [informe](informe/08-cache.md) sigue pendiente (#59).
- **E10.** El CI corre lint, typecheck, pruebas, build de Docker y gitleaks en cada PR. Las pruebas cubren la API y el
  frontend, y `pnpm test` falla si un proyecto no tiene ninguna (#78) o si su cobertura baja del piso medido (#70).
  Vercel despliega `main` y una vista previa por PR (#22). El job `deploy` del CI despliega `main` en Render con su
  Deploy Hook cuando pasan los checks, y falla si `/health` no responde 200 con el commit desplegado (#8, #41, D23). El
  README describe el disparador y cada etapa, y la sección 9 del [informe](informe/09-ci-cd.md) los resume (#60).
  Las seis corridas de `ci.yml` en `main` que ya habían terminado el 2026-12-11 dieron `success`, y la del commit
  `1b85b68` incluye el job `deploy` en verde.
- **E11.** Solo se versiona `.env.example`. Las credenciales viven solo en las plataformas, bajo la cuenta del
  equipo (#3, D13). La API lee `DATABASE_URL` del entorno y no arranca sin ella (#20). gitleaks revisa cada commit
  de todas las ramas y tags en cada PR y en cada push a `main` (#117).
- **E12.** La API escribe logs JSON con nivel, ruta y duración, que se ven en Render (#42). Envía a Sentry cada error
  5xx, y el frontend los suyos. El 2026-12-09 se comprobó en el despliegue: `pnpm --filter api sentry:check` creó el
  issue API-1, con la ruta `/sentry-check`, el método y una traza legible, y un error lanzado en la página publicada
  creó WEB-1 (#42). De la web llega una traza minificada, porque no se suben los source maps, y un bloqueador de
  anuncios impide el envío. Better Stack llama a `/health` cada 3 minutos, con 1 minuto de confirmación, y publica una
  página de estado que respondió 200 con «API /health» como _Operational_ el 2026-12-09 (#43). El panel de métricas
  existe y se probó en local: `GET /metrics` de la API y un tablero de Grafana con reportes por minuto, latencia p95,
  errores, 429, caché de `/status`, atraso del worker y pool de conexiones ([`observabilidad.md`](observabilidad.md),
  D30, #44). Una corrida local de k6 dio las cifras del panel, calculadas desde `/metrics` con un script y no
  leídas del tablero ([`carga.md`](carga.md#métricas-del-panel-44)). Faltan la prueba de que una caída avisa a los otros
  cuatro integrantes (#43) y ver el panel sobre la API desplegada (#44); por eso sigue `parcial`. La sección 11 del
  [informe](informe/11-observabilidad.md) lo describe y marca lo pendiente (#60).
- **E13.** El CI falla si una dependencia de producción tiene una vulnerabilidad alta o crítica (`pnpm audit`, #70).
  La API rechaza un reporte con campos de más o con valores fuera de las listas (#5). Los límites por dispositivo e IP
  con respuesta 429 están hechos (#30). El CAPTCHA invisible de Turnstile está hecho en el código: el formulario manda
  su token y la API lo verifica antes de los límites (#27, D29). La API y el sitio (`apps/web/vercel.json`) mandan
  cabeceras de seguridad, y un error 5xx responde con un mensaje fijo, sin el detalle del error
  ([`seguridad.md`](seguridad.md), #32). `seguridad.md` lista cada control con su prueba y lo que no cubre: no hay
  `Content-Security-Policy`, y las cabeceras no se comprobaron sobre el despliegue. Falta activar Turnstile en
  producción con las claves y probarlo ahí (#27, D29) [PENDIENTE]; sin `TURNSTILE_SECRET_KEY` la API no verifica el
  token. Por eso sigue `parcial`.
- **E14.** [`carga.md`](carga.md) trae la prueba de carga y sus números medidos: con 1 CPU la API no se acerca a su
  límite a 500 lecturas y 50 reportes por segundo, y con 0,1 CPU (el plan gratuito de Render) se satura cerca de 405
  lecturas y 41 reportes por segundo (#45). [`escalabilidad.md`](escalabilidad.md) ordena los cuellos de botella con
  esos datos, dice qué componentes tienen estado, qué cambia con 100 veces más tráfico y deja el stream de Redis como
  siguiente paso (#36, D21, D26). Con #39 el almacenamiento tampoco crece sin límite: los reportes crudos se borran a los 30 días y la línea base lee totales por hora. Las corridas son locales: no miden Render, la CDN, Supabase ni Upstash, y
  `escalabilidad.md` marca lo que falta medir como [PENDIENTE]. Sobre la cuota de Upstash: según `carga.md`, las
  corridas usaron la pila local sin Redis o un Redis local, así que no gastaron comandos de Upstash, y el script se
  niega a apuntar a producción sin `CONFIRM_PRODUCTION`. Lo que costaría una corrida contra Upstash (de unos 35.000 a
  unos 138.000 de los 500.000 comandos del mes) sale de un conteo en un Redis local, y no se midió en Upstash. Falta
  llevar el plan ante demanda masiva al informe (#58); por eso sigue `parcial`.

- **E15.** Terraform define el proyecto de Vercel y el servicio de Render en `infra/terraform`, con sus
  variables sin valores secretos y un `import` de cada recurso que ya existe (#63). El estado no se versiona y
  vive en un archivo local (D28). El CI revisa el formato y la validez, y compara con la plataforma real si están
  los secretos. El primer `plan` real (2026-12-10) dio 2 por importar, 1 por agregar, 2 por cambiar y 0 por destruir,
  por diferencias entre los módulos y la plataforma, y los módulos ya las declaran. El segundo dio 2 por importar,
  1 por agregar, 1 por cambiar y 0 por destruir: el cambio es solo la marca de sensible de `env_vars` en Render.
  Faltan un primer `apply`, que corre Oscar con sus credenciales, y Supabase y Upstash (#64). Se pasa a `hecho`
  cuando los dos issues cierran.

### Prácticas no aceptables (p. 8)

Estas reglas aplican siempre y no tienen issue propio:

- Presentar como producción algo que solo funciona en localhost.
- Versionar contraseñas, tokens, llaves privadas u otros secretos reales.
- Subir el proyecto en uno o pocos commits al final.
- Incluir tecnologías que el equipo no pueda explicar.
- Presentar código, documentación o infraestructura de terceros sin reconocer su origen.
- Preparar solo una demo visual sin poder mostrar despliegue, repositorio y componentes.

## Requisitos del producto

| ID  | Requisito                                                                                                                                    | Corte | Issues                                         | Estado  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------- | ------- |
| R1  | Estado por par de bancos (origen → destino): normal, posibles problemas o muchos reportes, comparando los últimos 15 minutos con lo habitual | 1, 2  | #4, #6, #7, #12, #15, #18, #21, #33, #37, #159 | parcial |
| R2  | Reportar en un toque y sin cuenta: banco de origen, banco de destino y qué pasó; máximo un reporte por dispositivo, par y 15 minutos         | 1, 2  | #4, #5, #15, #16, #18, #30                     | parcial |
| R3  | Detalle por banco: reportes de las últimas 24 horas como origen y como destino, y los pares más afectados                                    | 2     | #18, #25, #29, #159                            | parcial |
| R4  | Nunca decir "el banco está caído"; decir "N personas reportan problemas con … en los últimos 15 minutos"                                     | 1     | #6, #7, #15                                    | hecho   |
| R5  | Frenar el abuso: límite por dispositivo e IP, CAPTCHA invisible y respuesta 429                                                              | 2     | #27, #30                                       | parcial |
| R6  | Seguir funcionando si cae PostgreSQL, Redis, el worker o el CAPTCHA (plan de la sección 7 de la [propuesta](propuesta.md))                   | 2     | #26, #27, #38, #54, #159                       | parcial |
| R7  | Responder "¿dónde se rompe este pago?" en menos de 5 segundos, en un teléfono con mala señal                                                 | 1     | #7, #16, #18                                   | parcial |
| R8  | Quincena simulada con k6: de 5 a 500 lecturas y 50 reportes por segundo en 10 minutos, con un banco caído                                    | 2     | #45, #66                                       | parcial |

Evidencia de R1, R3 y R6:

- **R1.** Cada 30 segundos, el worker cuenta los reportes de los últimos 15 minutos y le da un nivel a
  cada uno de los 100 pares. Usa umbrales fijos (D19) y, con 3 días de historial a esa hora, compara
  con la línea base por hora (D20, #6, #33, `apps/api/src/levels.ts`). `GET /status` responde desde la
  memoria, y la CDN de Vercel guarda la respuesta 10 s (D26). La pantalla de estado muestra el
  resultado en «Tu banco», en los pares con reportes y en la matriz de 10 × 10, y pide el estado cada
  30 segundos (#159; pruebas en `apps/web/src/lib/status.test.ts` y `apps/web/src/routes/page.test.ts`).
  Con menos de 3 días de historial rigen solo los umbrales fijos, y la demo asume esos umbrales
  ([`datos.md`](datos.md)). Por eso sigue `parcial`. [PENDIENTE] Nadie comprobó en producción que la línea
  base use historial real (D20).
- **R3.** «Tu banco» muestra, para el banco elegido, los pagos de entrada (el banco es el destino) y de
  salida (es el origen), con el nivel de cada par y cuántos bancos tienen reportes. Usa los datos de
  `GET /status`, así que son los últimos 15 minutos, y guarda el banco en `?banco=` (#159,
  `apps/web/src/lib/bank-view.ts`). Faltan los reportes de las últimas 24 horas y los pares más
  afectados: necesitan la ruta del detalle en la API, que todavía no está en [`api.md`](api.md) (#29), y
  la pantalla (#25). Por eso sigue `parcial`.
- **R6.** Redis: si no responde, `POST /reports` sigue aceptando reportes con un límite por IP más bajo,
  `RATE_LIMIT_FALLBACK_IP_MAX`, y `GET /status` no usa Redis (#38, D27, D26). CAPTCHA: si Cloudflare no
  responde, el reporte pasa con ese mismo límite y la API lo registra (#27, D29); sin las claves en
  producción, la API no verifica nada (R5). Worker: si deja de contar, la API sigue sirviendo el último
  estado, y a los 2 minutos la pantalla avisa que puede estar desactualizado, con la hora de los datos y
  un botón para consultar de nuevo (#26, #159; `apps/web/src/lib/freshness.ts`). PostgreSQL: `POST /reports`
  responde 503 y `GET /status` sigue con el último estado ([`arquitectura.md`](arquitectura.md#si-algo-falla)).
  Por eso sigue `parcial`. [PENDIENTE] El modo degradado de PostgreSQL de la sección 7 de la
  [propuesta](propuesta.md) no existe y ningún issue lo cubre. [PENDIENTE] El issue #26 pedía el aviso a los
  3 minutos y en naranja, y sigue abierto: la pantalla usa 2 minutos y una banda oscura, y falta confirmar
  el cambio.

Evidencia de R5:

- **R5.** `POST /reports` acepta un reporte por dispositivo, par de bancos y ventana de 15 minutos, y 60
  reportes por IP y ventana. Al pasarlos, responde 429 con `Retry-After` (#30, [`api.md`](api.md#límites)).
  El formulario obtiene un token de Turnstile sin pedir nada, y `POST /reports` lo verifica con
  `TURNSTILE_SECRET_KEY`: sin token o con uno rechazado responde 403, y si Cloudflare no responde deja pasar el reporte
  con el límite por IP de `RATE_LIMIT_FALLBACK_IP_MAX` y registra el error (#27, D29,
  [`api.md`](api.md#verificación-de-turnstile)). Falta crear el widget en Cloudflare y poner las dos claves en Render y
  Vercel; hasta entonces la API no verifica nada y el requisito sigue `parcial`.

Evidencia de R8:

- **R8.** `tooling/k6/quincena.js` simula la quincena en 10 minutos, de 5 a 500 lecturas y de 1 a 50 reportes por
  segundo, con los reportes concentrados en un banco. La corrida completa contra la pila local pasó todos los
  umbrales (VM local, sin CDN, 2026-12-10; [`carga.md`](carga.md)). El script se niega a apuntar a producción sin una
  confirmación, y no toca la cuota de Upstash. Las métricas del panel de una corrida local están en `carga.md`, calculadas desde `/metrics` y no leídas del tablero; falta usarla en la demo (#66).

Evidencia de R7:

- **R7.** En un teléfono simulado con 3G lenta, la pantalla de estado aparece en unos 3 segundos contra una API
  falsa con los 100 pares (PR #98), y el formulario en medio segundo contra la API con PostgreSQL local (PR #103).
  Falta medirlo contra la versión desplegada; ningún issue lo cubre todavía.

Fuera del MVP: cuentas de usuario, comentarios, aplicación móvil nativa, alertas por Telegram (D11)
y sondeo automático de los servidores de los bancos (D22).
