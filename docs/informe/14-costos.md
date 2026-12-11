# 14. Costos

El proyecto cuesta $0 por mes: cada servicio corre en su plan gratuito y ningún integrante paga (D5). Esta sección lista esos servicios y sus límites, y estima qué cupo se cruza primero si el tráfico crece y qué precio falta verificar.

Los límites de los planes salen de la [propuesta](../propuesta.md#8-plataformas-y-costos), de [decisiones](../decisiones.md) y de los documentos del repositorio, y son de octubre a diciembre de 2026. [`escalabilidad.md`](../escalabilidad.md) ya avisa que no se comprobaron de nuevo con cada proveedor. [PENDIENTE: verificar el plan y el precio en la página oficial del proveedor, para cada fila de las tablas]

[PENDIENTE: confirmar en los paneles de cada plataforma que no hay cargos; no hay una factura en el repositorio y lo da quien administra la cuenta del equipo (D13)]

## Servicios usados y su plan gratuito

| Servicio             | Para qué                                                  | Plan              | Límites del plan gratuito escritos en el repositorio                                                                                                                                  |
| -------------------- | --------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel               | Frontend estático y su CDN, que guarda `/api/status` 10 s | Hobby             | 100 GB de ancho de banda al mes. Solo uso no comercial                                                                                                                                |
| Render               | API y worker, en un contenedor Docker                     | Servicio gratuito | 512 MB y una instancia. Se duerme tras 15 minutos sin tráfico y despertar tarda cerca de 1 minuto. 5 GB de ancho de banda al mes. 750 horas gratis al mes, de las que D5 usa unas 744 |
| Supabase             | PostgreSQL, fuente de verdad                              | Gratuito          | 500 MB. Pool de 15 conexiones. Se pausa tras 7 días de poca actividad. Sin respaldo automático ([respaldo](../respaldo.md))                                                           |
| Upstash              | Redis para los límites de reportes, opcional              | Gratuito          | 500.000 comandos al mes. Producción no lo usa: según #178, `REDIS_URL` no está definida en Render                                                                                     |
| Cloudflare Turnstile | CAPTCHA invisible                                         | Gratuito          | 1 millón de verificaciones al mes                                                                                                                                                     |
| Sentry               | Errores de la API y del navegador                         | Gratuito          | 5.000 errores al mes                                                                                                                                                                  |
| Better Stack         | Monitor de `/health` y página de estado                   | Gratuito          | Intervalo mínimo de 3 minutos (D5, 2026-12-09). La propuesta decía 30 s y 10 monitores; D5 corrigió el intervalo                                                                      |
| Grafana Cloud        | Panel de métricas de la API (#44)                         | Gratuito          | 10.000 series activas y 14 días de retención. La API genera unas 70 series ([observabilidad](../observabilidad.md#ver-la-api-desplegada))                                             |
| GitHub               | Repositorio público y Actions para el CI y el CD          | Gratuito          | Gratis en repositorios públicos (D6)                                                                                                                                                  |

Fuentes: [propuesta](../propuesta.md#8-plataformas-y-costos) (sección 8), [decisiones](../decisiones.md) (D2, D5, D6), [respaldo](../respaldo.md#qué-ofrece-supabase-en-el-plan-gratuito), [observabilidad](../observabilidad.md) y [arquitectura](../arquitectura.md).

Tres notas sobre esa tabla:

- **Render y el segundo servicio.** El monitor de Better Stack llama a `/health` cada 3 minutos para que la API no se duerma. Eso deja el servicio despierto unas 744 de las 750 horas del mes, así que no cabe un segundo servicio gratuito (D5). Por eso el worker corre dentro de la API (D1).
- **El pool de Supabase.** El límite de 15 conexiones viene de la propuesta. [`respaldo.md`](../respaldo.md) no lo encontró en la documentación de Supabase. [PENDIENTE: verificar el límite de conexiones en la página oficial de Supabase]
- **Grafana Cloud.** La cuenta estaba en una prueba de 14 días de un plan de pago cuando se probó, el 2026-12-11. [PENDIENTE: comprobar que el job sigue leyendo al terminar la prueba y qué cubre el plan gratuito; lo da quien administra la cuenta]

Terraform no suma costo: el estado vive en un archivo local y no se usa otra cuenta (D28). No hay créditos de respaldo: Azure for Students no aceptó al equipo y los créditos de AWS piden tarjeta internacional (D5, #53).

## Cuánto se usa hoy

No hay tráfico real ([escalabilidad](../escalabilidad.md)). La única medición es la corrida local de k6 del 2026-12-10, que no toca ningún servicio de la tabla ([carga](../carga.md)). Por eso el uso de cada cupo en producción no está medido.

[PENDIENTE: leer el uso real de cada cupo (ancho de banda de Vercel y Render, tamaño de la base en Supabase, errores de Sentry) en los paneles; lo da quien administra la cuenta del equipo]

## Estimación si la aplicación creciera

Es una estimación, no una medición. Parte de las cifras medidas en [`carga.md`](../carga.md) y sigue el método de [`escalabilidad.md`](../escalabilidad.md#qué-cambia-con-100-veces-más-tráfico).

### Supuestos

1. **Tráfico base.** La corrida completa de k6: 166.349 lecturas y 16.769 reportes en 10 minutos, con 2,6 GB de datos recibidos. Una lectura pesa unos 15,6 KB (medido, 1 CPU, [`carga.md`](../carga.md#resultados)).
2. **Dos días de pago al mes.** Cada uno con el tráfico de esa corrida y ningún otro tráfico. Es un supuesto de este informe, y deja fuera el tráfico fuera del pico.
3. **Crecimiento en línea recta.** 10 y 100 veces el tráfico base, como el análisis de escalabilidad.
4. **Las lecturas pasan por la CDN de Vercel (D26).** La salida cuenta contra Vercel y no contra Render. La CDN no se midió en producción.
5. **Sin compresión y sin Redis.** Los límites cuentan en la memoria de la API, según #178.
6. **Precios.** Solo los que están escritos en el repositorio.

### Consumo mensual de cada cupo (cálculo)

| Cupo                                          | Límite gratuito | 1 vez        | 10 veces       | 100 veces         |
| --------------------------------------------- | --------------- | ------------ | -------------- | ----------------- |
| Lecturas al mes                               | —               | 332.698      | 3.326.980      | 33.269.800        |
| Reportes al mes                               | —               | 33.538       | 335.380        | 3.353.800         |
| Salida de Vercel (lecturas por 15,6 KB)       | 100 GB          | 5,2 GB (5 %) | 52 GB (52 %)   | 520 GB (520 %)    |
| Verificaciones de Turnstile (una por reporte) | 1.000.000       | 33.538 (3 %) | 335.380 (34 %) | 3.353.800 (335 %) |

Dos cuentas más salen de [`escalabilidad.md`](../escalabilidad.md):

- **Sin CDN.** Con 1 vez, dos corridas suman 5,2 GB de salida de la API, y Render da 5 GB. La CDN de Vercel (D26) es lo que mantiene las lecturas fuera de esa cuota.
- **CPU de la API.** Con 1 CPU, la API usó 17,6 % de un núcleo en el pico (medido). Con la misma regla, 10 veces serían unos 1,8 núcleos y 100 veces, unos 17,6, sin CDN (estimación: supone costo en línea recta). Con 0,1 CPU, que `carga.md` toma como el plan gratuito de Render, la API se satura cerca de 405 lecturas y 41 reportes por segundo, por debajo del pico de la prueba.

No hay cifra para tres cupos. El tamaño en disco de un reporte no se midió, así que no se sabe cuándo se llenan los 500 MB de Supabase, y el borrado a los 30 días no está integrado (#39). El uso de Sentry no se midió. Upstash no cuenta, porque producción no lo usa. [PENDIENTE: medir el tamaño de una fila de `reports` y el uso de Sentry]

### Qué se paga, y desde cuándo

| Servicio  | Cuándo deja de bastar el plan gratuito                                                                                                                                                                                                                                  | Precio escrito en el repositorio                                                                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render    | Por CPU, antes que por ancho de banda: la corrida con 0,1 CPU falló 5 de 6 grupos de umbrales (medido, local). Un segundo servicio tampoco cabe en las horas gratis                                                                                                     | Starter, $7 al mes (D5). [PENDIENTE: cuánta CPU y memoria da Starter y qué plan cubriría 10 o 100 veces; verificar el plan y el precio en la página oficial del proveedor] |
| Vercel    | Con 100 veces: 520 GB contra 100 GB. Hobby es solo para uso no comercial                                                                                                                                                                                                | [PENDIENTE: verificar el plan y el precio en la página oficial del proveedor]                                                                                              |
| Turnstile | Con 100 veces: 3,35 millones de verificaciones contra 1 millón                                                                                                                                                                                                          | [PENDIENTE: verificar el plan y el precio en la página oficial del proveedor]                                                                                              |
| Supabase  | Sin cifra: falta el tamaño de un reporte. El plan gratuito no respalda la base y Pro guarda 7 días de respaldo ([respaldo](../respaldo.md))                                                                                                                             | Solo el complemento de recuperación a un momento, unos $100 al mes. [PENDIENTE: verificar el plan y el precio de Pro en la página oficial del proveedor]                   |
| Sentry    | Sin cifra: no se midió el uso                                                                                                                                                                                                                                           | [PENDIENTE: verificar el plan y el precio en la página oficial del proveedor]                                                                                              |
| Upstash   | No cuenta mientras producción no use Redis. Si se activara, las cuentas de [`carga.md`](../carga.md#cuidar-la-cuota-de-upstash) dan de unos 70.000 a unos 275.000 de los 500.000 comandos al mes con 1 vez, es decir, dos corridas (estimación: sale de un Redis local) | [PENDIENTE: verificar el plan y el precio en la página oficial del proveedor]                                                                                              |

El único precio escrito para un plan de pago de ese tipo es Render Starter, $7 al mes. Con los precios que faltan, el costo total con 10 o 100 veces el tráfico no se puede sumar sin inventarlo. [PENDIENTE: el total mensual con 10 y 100 veces; se calcula cuando estén los precios de la página oficial de cada proveedor]

Lo que sí se puede decir con lo medido: el costo de $0 deja de ser posible con 100 veces el tráfico. Cuatro cupos mensuales (Render, Vercel, Upstash y Turnstile) se agotan en minutos o menos, y la CPU pide varios núcleos ([escalabilidad](../escalabilidad.md#qué-cambia-con-100-veces-más-tráfico)). D5 descartó Render Starter por costo.

## Riesgos de costo

- **Los planes gratuitos pueden cambiar.** La propuesta los tomó de la documentación de cada plataforma en octubre de 2026 ([propuesta](../propuesta.md#11-fuentes)).
- **Render depende de un monitor.** Sin las llamadas de Better Stack, la API se duerme a los 15 minutos y la primera petición tarda cerca de un minuto (D5, [README](../../README.md#despliegue)).
- **Supabase pausa los proyectos con poca actividad.** No esperamos una pausa mientras el worker consulte la base cada 30 s, pero no está verificado ([respaldo](../respaldo.md#qué-ofrece-supabase-en-el-plan-gratuito)).
- **Sin respaldo automático.** El equipo saca el respaldo con `pg_dump`; no tiene costo, pero depende de que alguien lo corra ([respaldo](../respaldo.md)).

Fuentes: [propuesta](../propuesta.md) (secciones 4 y 8), [decisiones](../decisiones.md) (D1, D5, D6, D26, D28), [carga](../carga.md), [escalabilidad](../escalabilidad.md), [respaldo](../respaldo.md), [observabilidad](../observabilidad.md) y [requisitos](../requisitos.md) (E14).
