# 2. Alcance funcional

Esta sección dice qué hace el monitor hoy, qué deja fuera y cómo lo usa cada persona. El estado de cada función sale del registro de [requisitos](../requisitos.md), que es la única fuente del estado de un requisito. El contrato exacto de la API está en [api](../api.md).

## Funciones incluidas

| ID  | Función                           | Qué hace hoy                                                                                                                                                                             | Estado en el registro |
| --- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| R1  | Estado por par de bancos          | Un nivel para cada uno de los 100 pares origen → destino, recalculado cada 30 s con los reportes de los últimos 15 minutos                                                               | parcial               |
| R2  | Reportar en un toque, sin cuenta  | Banco de origen, banco de destino y tipo de falla. Un reporte por dispositivo, par y 15 minutos                                                                                          | parcial               |
| R3  | Detalle por banco                 | «Tu banco» muestra los pagos de entrada y de salida con los últimos 15 minutos. Faltan las 24 horas y los pares más afectados                                                            | parcial               |
| R4  | Nunca decir «el banco está caído» | Los textos solo cuentan personas que reportan                                                                                                                                            | hecho                 |
| R5  | Frenar el abuso                   | Límite por dispositivo e IP, respuesta 429 y verificación de Turnstile en la API                                                                                                         | parcial               |
| R6  | Seguir funcionando si algo falla  | Plan para PostgreSQL, el worker, el CAPTCHA y Redis (ver «Cuando algo falla»)                                                                                                            | parcial               |
| R7  | Responder en menos de 5 segundos  | En un teléfono simulado con 3G lenta, la pantalla aparece en unos 3 s contra una API falsa y el formulario en medio segundo contra una API local. Falta medirlo en la versión desplegada | parcial               |
| R8  | Quincena simulada con k6          | De 5 a 500 lecturas y de 1 a 50 reportes por segundo en 10 minutos, con reportes concentrados en un banco                                                                                | parcial               |
| —   | Compartir el estado de un banco   | El botón «Compartir» de «Tu banco» usa la API de compartir del navegador y, si no existe, copia el enlace al portapapeles (#160)                                                         | sin requisito propio  |

Fuentes: [requisitos](../requisitos.md) (R1 a R8), [`share.ts`](../../apps/web/src/lib/share.ts) y [`BankPanel.svelte`](../../apps/web/src/lib/components/BankPanel.svelte).

### Bancos y tipos de falla

Los 10 bancos del MVP son Banco de Venezuela, Banesco, Mercantil, BBVA Provincial, Banco Nacional de Crédito, Bancamiga, Banco Digital de los Trabajadores, Bancaribe, Banco Exterior y Banco Plaza. Los pares incluyen un banco consigo mismo, porque una transferencia dentro del mismo banco también puede fallar ([api](../api.md#bancos-del-mvp)).

Hay cuatro tipos de falla, y el formulario los muestra con estos textos ([`banks.ts`](../../apps/web/src/lib/banks.ts)): «El pago no sale», «Sale pero no llega», «La app da error» y «El punto de venta falla».

### Cómo se decide el nivel de un par

| Nivel                | Reportes en 15 minutos (D19) | Con 3 días de historial (D20)  |
| -------------------- | ---------------------------- | ------------------------------ |
| `normal`             | 0                            | Por debajo de 2 veces la base  |
| `posibles_problemas` | De 1 a 4                     | 2 veces la línea base por hora |
| `muchos_reportes`    | 5 o más                      | 4 veces la línea base por hora |

La línea base es el promedio de reportes por ventana de 15 minutos a esa hora del día, en los últimos 14 días, y exige reportes en al menos 3 días distintos a esa hora ([api](../api.md#niveles-de-un-par), [`levels.ts`](../../apps/api/src/levels.ts)). Con menos historial rigen solo los umbrales fijos, y la demo asume esos umbrales ([datos](../datos.md)). [PENDIENTE: comprobar en producción que la línea base use historial real; nadie lo hizo (D20)]

### La pantalla de estado

La pantalla tiene tres bloques. «Tu banco» muestra los pagos de entrada (los que llegan al banco) y de salida (los que salen de él), cada uno con su nivel. «Con reportes ahora» lista los pares que no están en nivel normal. «Todos los pares» es la matriz de 10 × 10. El banco elegido queda en `?banco=`, así que un enlace abre el mismo banco en otro teléfono ([README](../../README.md#qué-hace-el-mvp)).

El estado se pide al abrir y cada 30 segundos con la pestaña visible ([`status.ts`](../../apps/web/src/lib/status.ts)). Si tiene más de 2 minutos, la pantalla avisa que los datos pueden estar desactualizados ([`freshness.ts`](../../apps/web/src/lib/freshness.ts)). El texto de cada par dice «N personas reportan problemas con pagos de {origen} a {destino} en los últimos 15 minutos» ([api](../api.md#el-texto-de-message-r4)).

### Cuando algo falla

| Qué falla                  | Qué pasa                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL                 | `POST /reports` responde 503 y el formulario pide intentar de nuevo. `GET /status` sirve el último estado                                    |
| El worker                  | La API sigue sirviendo el último estado y, a los 2 minutos, la pantalla avisa que puede estar desactualizado                                 |
| Turnstile                  | Si Cloudflare no responde, el reporte pasa con un límite por IP más bajo (`RATE_LIMIT_FALLBACK_IP_MAX`, 10 por defecto) y la API lo registra |
| Redis, si estuviera activo | Los límites pasan a la memoria de la API, con el mismo límite por IP más bajo (D27). Producción no usa Redis                                 |
| Abuso                      | 1 reporte por dispositivo, par y 15 minutos y 60 por IP en la misma ventana. Al pasarlos, 429 con `Retry-After`                              |

Fuentes: [requisitos](../requisitos.md) (R5, R6), [arquitectura](../arquitectura.md#si-algo-falla), [api](../api.md#límites), [`config.ts`](../../apps/api/src/config.ts), D27 y D29 en [decisiones](../decisiones.md). [PENDIENTE: el modo degradado de PostgreSQL de la sección 7 de la propuesta no existe y ningún issue lo cubre]

## Exclusiones

| Fuera del MVP                                 | Motivo                                                                                                        | Fuente                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Cuentas de usuario y comentarios              | Reportar no pide cuenta (R2). No hay otro motivo registrado                                                   | [propuesta](../propuesta.md), sección 3   |
| Aplicación móvil nativa                       | Sin motivo registrado en el repositorio                                                                       | [propuesta](../propuesta.md), sección 3   |
| Alertas por Telegram                          | El enunciado no las pide y avisar sin cuentas deja abierta la suscripción                                     | D11                                       |
| Sondeo automático de los servidores de bancos | El estado sale solo de los reportes. Un servicio aparte para las sondas no cabe en las horas gratis de Render | D22                                       |
| Stream de Redis para guardar reportes         | `POST /reports` escribe en PostgreSQL. El stream queda como siguiente paso del análisis de escalabilidad      | D21, [escalabilidad](../escalabilidad.md) |

El registro de requisitos repite la lista de exclusiones ([requisitos](../requisitos.md), «Fuera del MVP»).

## Lo que falta dentro del alcance

- El detalle por banco de las últimas 24 horas y los pares más afectados (R3). [PENDIENTE: la ruta de la API y la pantalla, #29 y #25]
- Activar y probar Turnstile en producción (R5). [PENDIENTE: claves en Render y Vercel y una prueba de punta a punta]
- Los totales por hora y el borrado a los 30 días. [PENDIENTE: #39 no está integrado en `main`]
- Medir el tiempo de respuesta contra la versión desplegada (R7). [PENDIENTE: ningún issue lo cubre todavía]
- Confirmar el aviso de datos desactualizados: el issue #26 pedía 3 minutos y naranja, y la pantalla usa 2 minutos. [PENDIENTE: decisión en #26]

## Casos de uso principales

| Persona           | Qué quiere                                           | Qué hace en la aplicación                                                                                                                                                          |
| ----------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comercio          | Decidir si entrega la mercancía                      | Abre la pantalla de estado y elige su banco en «Tu banco». Lee los pagos de entrada, que son los que le llegan. Con ese nivel decide si entrega, espera o pide otro método de pago |
| Quien paga        | Decidir si reintenta, espera o paga desde otro banco | Elige su banco en «Tu banco» y lee los pagos de salida. Si toca un banco de la lista, la pantalla abre ese par y ofrece reportarlo                                                 |
| Cualquier persona | Avisar que su pago falló                             | Abre la página de reporte, elige origen, destino y tipo de falla, y envía. No crea cuenta. Si repite el mismo par antes de 15 minutos, la API responde 429                         |
| Cualquier persona | Pasar el estado de un banco a otra persona           | En «Tu banco» toca «Compartir». El navegador abre su menú de compartir o, si no lo tiene, copia el enlace con `?banco=` al portapapeles                                            |

Los dos primeros casos son los usuarios objetivo de la [sección 1](01-resumen-ejecutivo.md#usuarios-objetivo). La aplicación no recomienda qué hacer: muestra cuántas personas reportan y la decisión es de quien mira.

Fuentes: [README](../../README.md#qué-hace-el-mvp), [propuesta](../propuesta.md) (sección 3), [`+page.svelte` de reportar](../../apps/web/src/routes/reportar/+page.svelte) y [`share.ts`](../../apps/web/src/lib/share.ts).
