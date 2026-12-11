# 16. Conclusiones

Estas conclusiones salen de lo que ya está en `docs/` y en `main` al 2026-12-11. Cada una enlaza su fuente. Lo que ninguna medición respalda va al final, en «Lo que no se puede concluir todavía».

## Diseño

- **Una sola pieza desplegable bastó para el MVP.** La API y el worker comparten proceso (D1) porque Render no ofrece workers ni cron gratis. El costo está en el código: el worker cuenta las filas de la ventana de 15 minutos en el mismo proceso que atiende las peticiones ([`escalabilidad.md`](../escalabilidad.md#5-el-worker-lee-todos-los-reportes-de-la-ventana)).
- **El sistema muestra reportes de personas, no un hecho comprobado.** El nivel de cada par sale de contar reportes en 15 minutos, con umbrales fijos (D19) y, con 3 días de historial a esa hora, con una línea base por hora (D20). La interfaz dice cuántas personas reportan problemas y nunca afirma que un banco falla (R4, [`requisitos.md`](../requisitos.md)).
- **La lectura no toca la base.** `GET /status` responde desde la memoria de la API y la CDN de Vercel guarda la respuesta 10 s (D26). El costo es un estado visible con hasta unos 50 s de atraso, frente a una ventana de 15 minutos ([`datos.md`](../datos.md#la-caché-del-estado-la-cdn-de-vercel)).
- **La consistencia manda en la escritura y la disponibilidad en la lectura.** Con PostgreSQL sin responder, `POST /reports` responde 503 y no finge guardar, y `GET /status` sirve el último estado ([`arquitectura.md`](../arquitectura.md#si-algo-falla)).
- **Redis no justificó su costo.** Entró como pieza central (D4), perdió el stream (D21) y la copia del estado (D26), y hoy solo cuenta límites. Su eliminación está decidida pero no hecha ([#178](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/178), abierto; [sección 15](15-problemas-y-decisiones.md)).

## Despliegue

- **El camino a producción es automático y verificable.** `main` solo recibe PR con `checks`, `docker`, `secrets` e `issue` en verde, y con merge commit (D8, D14). El job `deploy` llama al Deploy Hook de Render y exige que `/health` responda 200 con el commit fusionado (D23). La corrida `48616852031` de `main` (2026-12-10) terminó con `checks`, `docker`, `secrets` y `deploy` en verde ([sección 9](09-ci-cd.md)).
- **Quedan huecos conocidos.** No hay reversión automática, y el frontend de Vercel no tiene prueba posterior porque el sitio estático no dice qué commit sirve ([sección 9](09-ci-cd.md)).
- **El mismo contenedor corre en el CI y en Render.** El CI construye la imagen de la API, la arranca y exige que `/health` responda; Render corre esa imagen ([`contenedor.md`](../contenedor.md), [sección 6](06-contenedores.md)).
- **La infraestructura como código está a medias.** Terraform describe Vercel y Render y su segundo `plan` real solo muestra los `import`, las variables de Vercel por crear y la marca de sensible de Render, pero no se aplicó nada; Supabase y Upstash siguen en sus paneles ([sección 13](13-infraestructura-como-codigo.md), D28).
- **Los secretos no están en el repositorio.** Viven en las plataformas, bajo una cuenta del equipo (D13), y gitleaks revisa cada commit de todas las ramas (E11 en [`requisitos.md`](../requisitos.md)).

## Operación en la nube

- **Los límites de los planes gratuitos fueron el principal riesgo operativo.** Render duerme el servicio tras 15 minutos sin tráfico, y Supabase pausa el proyecto tras 7 días de poca actividad y no hace respaldos ([`respaldo.md`](../respaldo.md#qué-ofrece-supabase-en-el-plan-gratuito), D5). Una pausa de Supabase impidió desplegar en producción desde el 2026-12-07 ([#156](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/156)).
- **La operación se observa por varias vías.** La API escribe logs JSON y envía sus errores 5xx a Sentry; Better Stack llama a `/health` cada 3 minutos; `GET /metrics` alimenta un tablero de Grafana que el 2026-12-11 leyó la API desplegada desde Grafana Cloud ([`observabilidad.md`](../observabilidad.md#ver-la-api-desplegada), [sección 11](11-observabilidad.md)).
- **La base se respalda a mano.** El equipo saca el respaldo con `pg_dump` y lo restauró en una base local el 2026-12-11, con las mismas filas ([`respaldo.md`](../respaldo.md)).
- **El primer límite medido es la CPU de la API.** Con 1 CPU usó 17,6 % de un núcleo a 500 lecturas y 50 reportes por segundo y pasó todos los umbrales; con 0,1 CPU fallaron 5 de 6 grupos ([`carga.md`](../carga.md#resultados), [`escalabilidad.md`](../escalabilidad.md#1-la-cpu-de-la-api)). Con 100 veces más tráfico, los cupos mensuales se agotan en minutos o menos y el costo de $0 (D5) deja de ser posible.
- **La seguridad cubre lo mínimo y lo dice.** Hay cabeceras de seguridad, límites por dispositivo e IP con 429 y errores 5xx sin detalle. No hay `Content-Security-Policy` ni análisis estático ([`seguridad.md`](../seguridad.md#lo-que-no-cubre)).

## Lo que no se puede concluir todavía

Estas conclusiones valen para lo que se midió y se probó. Quedan abiertas las cuestiones siguientes.

- **Render, la CDN y Supabase bajo carga.** Las corridas de k6 son locales y no miden esas plataformas ([`carga.md`](../carga.md#lo-que-estos-resultados-no-prueban)). [PENDIENTE: una corrida contra un entorno remoto y la lectura de `x-vercel-cache` con tráfico; las hace quien tiene acceso a Render y a Vercel.]
- **Turnstile en producción.** Está en el código, y nadie lo probó de punta a punta en producción ([`seguridad.md`](../seguridad.md#lo-que-no-cubre)). [PENDIENTE: activar y probar el widget con sus claves.]
- **Avisos de falla.** Falta comprobar que una falla de `/health` avisa a los otros cuatro integrantes ([#43](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/43)). [PENDIENTE: la prueba la hace el equipo con el monitor de Better Stack.]
- **Datos por hora.** El borrado de reportes a los 30 días y los totales por hora no están en `main`: su PR sigue abierto ([PR #163](https://github.com/odjaramillo/monitor-caidas-bancarias/pull/163), [#39](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/39)). [PENDIENTE: integrarlo y actualizar esta sección.]
- **Línea base por hora con historial real.** [`requisitos.md`](../requisitos.md) (R1) dice que nadie comprobó en producción que use historial real. [PENDIENTE: comprobarlo con datos reales.]
- **Detalle por banco.** Las últimas 24 horas y los pares más afectados dependen de los issues [#25](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/25) y [#29](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/29), abiertos.
- **Modo degradado de PostgreSQL.** El plan de la propuesta no existe en el código y ningún issue lo cubre (R6 en [`requisitos.md`](../requisitos.md)).
- **Infraestructura como código.** [PENDIENTE: un primer `apply` y la integración de [#64](https://github.com/odjaramillo/monitor-caidas-bancarias/issues/64); los corre la persona con las credenciales.]
- **Estado de los requisitos.** De los 18 requisitos del enunciado, 5 están en `hecho`, 11 en `parcial` y 2 en `pendiente` (E16 y E17), según [`requisitos.md`](../requisitos.md).

Fuentes: [requisitos](../requisitos.md) (E16, E18), [decisiones](../decisiones.md), [arquitectura](../arquitectura.md), [escalabilidad](../escalabilidad.md), [carga](../carga.md), [respaldo](../respaldo.md), [seguridad](../seguridad.md), [observabilidad](../observabilidad.md) y las secciones [6](06-contenedores.md), [9](09-ci-cd.md), [11](11-observabilidad.md) y [13](13-infraestructura-como-codigo.md).
