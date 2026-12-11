# Hoja de defensa

Defensa final: **15 y 16 de diciembre de 2026** (enunciado, sección 7). El día y la hora los fija el
profesor en el laboratorio del grupo. Máximo 20 minutos por grupo; la presentación dura menos de 15 y
el resto son preguntas (#65). La demo es en vivo sobre la versión desplegada. Un video solo se usa si el
profesor lo autoriza.

## Orden y quién explica

| Min   | Quién                                    | Qué explica                                                                                                         | Lo que muestra                                    |
| ----- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 0:00  | Ivifer Pita (Frontend)                   | El problema, los usuarios y el alcance del MVP. Por qué la pantalla nunca dice "el banco está caído" (R4)           | La pantalla de estado                             |
| 2:30  | Juan Brillembourg (Datos y caché)        | La arquitectura y los modelos de servicio: qué tiene estado, PostgreSQL, Redis solo para límites, CDN como caché    | El diagrama de [arquitectura](../arquitectura.md) |
| 5:00  | Luis Torres (API e ingesta)              | Demo: enviar un reporte desde un teléfono, la validación y el 429 al repetirlo                                      | El formulario y la respuesta de `POST /reports`   |
| 7:30  | Fernando Liendo (Worker y detección)     | Demo: el estado cambia en la pasada siguiente (hasta unos 50 s con la CDN). Niveles, ventana de 15 min y línea base | La pantalla de estado después del reporte         |
| 10:00 | Oscar Jaramillo (Plataforma y operación) | Repositorio, contenedor, CI/CD, logs, Sentry, Better Stack y qué pasa si cae un componente                          | Actions, logs de Render, página de estado         |
| 15:00 | Todos                                    | Preguntas del profesor y defensa técnica                                                                            | Los documentos de [este ensayo](README.md)        |

La distribución sigue la del enunciado (0 a 5 problema y arquitectura, 5 a 10 demo, 10 a 15 repositorio y
operación, 15 a 20 preguntas). Los roles salen de la tabla de [Equipo](../../README.md#equipo).

## Antes de entrar (30 minutos antes)

- [ ] `curl -s https://monitor-caidas-bancarias.onrender.com/health` responde `ok` y el `commit` del último
      merge en `main`. Si la API estaba dormida, la primera respuesta tarda 50 s o más: despiértala ahora.
- [ ] La pantalla de estado carga en el teléfono de la demo, con señal.
- [ ] Pestañas abiertas: la pantalla, el formulario, Actions (última corrida de `main`), los logs de Render,
      la página de estado de Better Stack, el repositorio y [calidad](../calidad.md).
- [ ] `gh auth status` sin error, y `gh run list --workflow=ci.yml --branch main --limit 3` muestra corridas en verde.
- [ ] `git shortlog -sn HEAD` muestra commits de los cinco integrantes.
- [ ] La imagen y `compose` locales arriba, para el fallo simulado: ver la [simulación de fallos](simulacion-de-fallos.md).
- [ ] Nadie abre el `.env` ni un panel con secretos en pantalla.

## Si algo falla durante la demo

- **La API de Render duerme o tarda:** di que el plan gratuito duerme tras 15 minutos y que Better Stack la
  despierta cada 3 minutos (D5). Mientras tanto sigue con la arquitectura.
- **Un servicio externo no responde (Vercel, Render, Supabase):** muestra el estado en su página de estado y
  pasa a la parte local. El video grabado solo se usa con autorización del profesor.
- **Una pregunta sin respuesta:** di qué dice el repositorio y qué falta. No inventes cifras y no digas
  que "la IA lo generó": no es una justificación técnica válida (enunciado, sección 14).

## Lo que no se presenta como hecho

Estado al 2026-12-11. Cada punto se cambia por su evidencia cuando se integre, y sale de la tabla cuando queda
hecho. El estado de cada requisito está en [requisitos](../requisitos.md).

| Pendiente                                 | Issue    | Qué decir hoy                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CAPTCHA de Turnstile                      | #27      | El código está y la API lo verifica si tiene `TURNSTILE_SECRET_KEY`. Falta activarlo en producción (el widget en Cloudflare y las claves en Render y Vercel) y probarlo ahí [PENDIENTE]                                                                                                                                               |
| Cabeceras de seguridad                    | #32      | Las cabeceras de la API y del sitio, y el mensaje fijo de los 5xx, están en el código con sus pruebas ([seguridad](../seguridad.md)). No hay `Content-Security-Policy`. Las cabeceras se comprobaron con una solicitud HEAD sobre el despliegue el 2026-12-11; el mensaje fijo de los 5xx, no                                         |
| Panel de métricas                         | #44      | `GET /metrics` y el tablero existen y se probaron en local. Una corrida local de k6 dio sus cifras, calculadas con un script y no leídas del tablero ([carga](../carga.md#métricas-del-panel-44)). El 2026-12-11 se vieron sobre la API desplegada, con Grafana Cloud; falta ver reportes por minuto y 429 con tráfico                |
| Prueba de carga con k6 y guion de la demo | #45, #66 | La demo usa un reporte real. La quincena simulada es una prueba local de k6: con 1 CPU pasa todos los umbrales y con 0,1 CPU fallan 5 de 6 grupos. No mide Render ni la CDN. El script se niega a apuntar a producción, y la cuota de Upstash del entorno desplegado nunca se midió ([carga](../carga.md#cuidar-la-cuota-de-upstash)) |
| Análisis de escalabilidad                 | #36      | Está escrito ([escalabilidad](../escalabilidad.md)) con las cifras de la prueba local. Render, la CDN, Supabase y Upstash no se midieron, y el plan ante demanda masiva aún no está en el informe (#58)                                                                                                                               |
| Terraform                                 | #63, #64 | Vercel y Render están descritos en Terraform. Hubo dos `plan` reales (2026-12-10), con 0 por destruir. Falta el primer `apply`, que corre Oscar con sus credenciales. Supabase y Upstash siguen a mano                                                                                                                                |
| Aviso de una caída por correo             | #43      | El monitor de `/health` cada 3 minutos y la página de estado existen. Falta la prueba de que los otros cuatro integrantes reciben el aviso                                                                                                                                                                                            |
| Purga de reportes a los 30 días           | #39      | Falta la purga: su PR (#163) sigue abierto, sin fusionar. El respaldo no es de Supabase (su plan gratuito no respalda): el equipo lo saca con `pg_dump` y ensayó la restauración en local ([respaldo](../respaldo.md))                                                                                                                |
| Aviso de estado viejo                     | #26      | La pantalla avisa desde los 3 minutos con una nota naranja, y el resto se ve en gris (#26, #165; el diseño base es #159)                                                                                                                                                                                                              |

## Las seis preguntas del enunciado

Los cinco responden las seis, cada uno con sus palabras. Las respuestas están al inicio del
[banco de preguntas](preguntas-por-componente.md#las-seis-preguntas-del-enunciado-p-7).
