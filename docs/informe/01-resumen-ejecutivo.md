# 1. Resumen ejecutivo

El monitor de caídas bancarias es una aplicación web que muestra, a partir de reportes de usuarios, en qué tramo de un pago entre bancos de Venezuela hay reportes de problemas: el banco de origen, el de destino o la Cámara de Compensación Electrónica (CCE) del BCV que los conecta. Es el proyecto integrador de Computación en la Nube (INFO-02028, UCAB, 2026) y está desplegado en Internet ([README](../../README.md)).

El monitor no comprueba nada por su cuenta. Cuenta lo que reportan las personas y calcula un estado a partir de ese conteo (D22).

## El problema

Las fallas bancarias en Venezuela son frecuentes y se concentran en los días de pago. La gente se entera por X, no por el banco. Según El Diario, citado en la [propuesta](../propuesta.md) (sección 2), el 15-05-2026 hubo transferencias retenidas en Banesco, Mercantil, BDV, Provincial y Banco Plaza en plena quincena, y Banco Plaza atribuyó la falla a la CCE ([README](../../README.md#problema-usuarios-y-alcance-del-mvp)).

Cuando la app del banco no abre, la falla se ve sola. Las otras no: el pago sale y no llega, el banco propio funciona pero el de destino no, o la falla está en la CCE. Desde la app del banco eso no se distingue.

La propuesta no encontró ningún servicio dedicado a fallas de bancos venezolanos. Revisó X y las notas de prensa, los canales oficiales de los bancos, GeoBlackout y Downdetector, que el 22-10-2026 no tenía páginas de bancos venezolanos ([propuesta](../propuesta.md), sección 2). Esas revisiones son de octubre de 2026 y no se repitieron para este informe.

## Usuarios objetivo

- **Comercio (usuario principal).** Un cliente muestra «operación exitosa» y el dinero no llega. El comercio decide si entrega la mercancía, espera o pide otro método de pago.
- **Quien paga.** El pago salió de su cuenta y no llegó. Quiere saber si reintenta, espera o paga desde otro banco.

Fuente: [README](../../README.md#usuarios-objetivo) y [propuesta](../propuesta.md) (sección 3).

## La solución

Quien paga o cobra reporta en un toque qué falló: banco de origen, banco de destino y uno de cuatro tipos de falla. No necesita cuenta. Cada 30 segundos, el worker cuenta los reportes de los últimos 15 minutos y le da un nivel a cada uno de los 100 pares origen → destino que forman los 10 bancos del MVP: `normal`, `posibles_problemas` o `muchos_reportes` ([API](../api.md#niveles-de-un-par)).

La pantalla de estado tiene tres bloques: «Tu banco», con los pagos de entrada y de salida del banco elegido, «Con reportes ahora» y la matriz de 10 × 10 con todos los pares. Pide el estado al abrirse y cada 30 segundos mientras la pestaña está visible. El detalle de cada función está en la [sección 2](02-alcance-funcional.md).

La pantalla nunca dice «el banco está caído». Dice cuántas personas reportan problemas con un pago en los últimos 15 minutos (R4). El artículo 226 de la Ley de Instituciones del Sector Bancario castiga difundir noticias no confirmadas sobre un banco ([propuesta](../propuesta.md), sección 3). Un nivel alto significa que muchas personas reportan, no que un banco falle.

## Cómo está construido

Es un monolito con un worker: la API y el worker corren en el mismo proceso, dentro de un solo contenedor, sin Kubernetes ni microservicios (D1).

| Pieza                    | Plataforma                      | Qué hace                                                                        |
| ------------------------ | ------------------------------- | ------------------------------------------------------------------------------- |
| Frontend                 | Vercel (SvelteKit estático)     | Muestra el estado y el formulario. Su CDN guarda `GET /status` 10 s (D3, D26)   |
| API y worker             | Render (Docker, plan gratuito)  | Valida y guarda los reportes, frena el abuso y sirve el estado desde la memoria |
| Base de datos            | Supabase (PostgreSQL)           | Fuente de verdad: los bancos y los reportes                                     |
| Servicios externos       | Turnstile, Sentry, Better Stack | CAPTCHA invisible, errores y monitor de `/health`                               |
| Panel de métricas        | Prometheus y Grafana            | Lee `GET /metrics` de la API, en local o en Grafana Cloud (D30)                 |
| Integración y despliegue | GitHub Actions                  | Revisa cada PR y despliega la API en Render al fusionar en `main` (D23)         |

Redis sigue en el código para los contadores de los límites de reportes, pero es opcional y producción no lo usa: según #178, `REDIS_URL` no está definida en Render. Ese issue decidió quitarlo del proyecto y esa eliminación no está hecha. Los límites cuentan hoy en la memoria de la API ([arquitectura](../arquitectura.md), [decisiones](../decisiones.md) D26 y D27).

La arquitectura completa está en la [sección 3](03-arquitectura.md) y los modelos de servicio, en la [sección 5](05-modelos-cloud.md).

## Estado a hoy

| Qué                                       | Estado                                                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend y API desplegados                | Públicos. El 22-10-2026, un reporte enviado desde un teléfono apareció en la pantalla de estado ([README](../../README.md#despliegue))                                          |
| Estado por par y reporte sin cuenta       | En producción (R1, R2; [README](../../README.md#problema-usuarios-y-alcance-del-mvp))                                                                                           |
| Límites de reportes y respuesta 429       | Hechos (#30)                                                                                                                                                                    |
| CAPTCHA invisible de Turnstile            | Hecho en el código (#27). Nadie lo probó de punta a punta en producción. [PENDIENTE: confirmar que las claves están activas en Render y Vercel y probar el flujo en producción] |
| Detalle por banco de las últimas 24 horas | No existe. La vista por banco usa los últimos 15 minutos (#159). [PENDIENTE: la ruta de la API y la pantalla, #29 y #25]                                                        |
| Totales por hora y borrado a los 30 días  | [PENDIENTE: #39 no está integrado en `main`]                                                                                                                                    |
| Aviso de datos desactualizados            | La pantalla avisa a los 2 minutos. El issue #26 pedía 3 minutos y naranja. [PENDIENTE: confirmar el cambio en #26]                                                              |
| Prueba de carga                           | Una corrida local el 2026-12-10. No mide Render, la CDN, Supabase ni Upstash ([carga](../carga.md))                                                                             |
| Usuarios reales                           | Ninguno todavía. La demo usa datos sembrados y la prueba de carga ([escalabilidad](../escalabilidad.md), [propuesta](../propuesta.md) sección 10)                               |
| Costo                                     | $0 por mes, con el plan gratuito de cada servicio (D5). Ver la [sección 14](14-costos.md)                                                                                       |

Fuentes: [requisitos](../requisitos.md) (E4, R1 a R8), [decisiones](../decisiones.md) y las que cada fila enlaza.
