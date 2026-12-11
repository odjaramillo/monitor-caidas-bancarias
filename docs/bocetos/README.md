# Bocetos de las pantallas

Bocetos en tamaño de teléfono de las tres pantallas del MVP (#18). Sirven para que el equipo acuerde
cómo se ven antes de programarlas: la pantalla de estado (#7) y el formulario (#16) en el Corte 1, y
el detalle por banco (#25) en el Corte 2.

Los bancos, los tipos de falla y los textos salen de [`docs/api.md`](../api.md). Las decisiones de
abajo se acordaron en la revisión del PR #95.

> **Estos bocetos son del primer corte.** Se hicieron antes de programar las pantallas y la de estado
> ya no se parece a ellos. Se rediseñó (#159): hoy muestra «Tu banco» con su entrada y su salida, los
> pares con reportes y una matriz de 10 × 10, y avisa cuando el estado está viejo. Esa pantalla se
> describe en [Arquitectura](../arquitectura.md) y en el
> [README](../../README.md#qué-hace-el-mvp), y la muestra la aplicación. El formulario sigue
> pidiendo origen, destino y qué pasó, con otro aspecto. El detalle de 24 horas por banco sigue sin
> hacerse (#25). Las pantallas nuevas están en
> [Capturas del segundo corte](#capturas-del-segundo-corte).

## Capturas del segundo corte

Pantalla de estado y formulario de reporte tal como quedaron después del rediseño (#159), en teléfono
y en escritorio. Los bocetos de más abajo se conservan como historia del primer corte.

### Pantalla de estado

![Pantalla de estado en teléfono: Tu banco con Banesco, las pestañas Entrada y Salida y el par con más reportes](estado-movil.png)

![Pantalla de estado en teléfono: la lista Con reportes ahora, con los pares de muchos reportes y de posibles problemas](estado-movil-reportes.png)

![Pantalla de estado en teléfono: la matriz de 10 × 10 con la fila de Banesco resaltada](estado-movil-matriz.png)

![Pantalla de estado en escritorio: Tu banco, Con reportes ahora y la matriz de 10 × 10 en una sola página](estado-escritorio.png)

![Pantalla de estado en teléfono con la nota naranja «Estos datos pueden estar desactualizados.», la hora de los datos y el botón Actualizar ahora, y el resto de la pantalla en gris](estado-viejo-movil.png)

El aviso de la última imagen es el de `main`: aparece cuando el estado tiene más de 3 minutos
([`apps/web/src/lib/freshness.ts`](../../apps/web/src/lib/freshness.ts)). La nota es naranja y el
resto de la pantalla se ve en gris (#26, #165).

### Formulario de reporte

![Formulario de reporte en teléfono: dos listas de bancos y cuatro botones de tipo de falla](reportar-movil.png)

![Formulario de reporte en escritorio: el trayecto del pago a la izquierda y los tres pasos a la derecha](reportar-escritorio.png)

### Cómo se hicieron

- Sitio local (`pnpm --filter web build` y `vite preview`, commit `a5a38b8`), Chromium de Playwright, el
  2026-12-11. Ningún reporte ni petición salió a producción.
- Sin API: se interceptó `GET /status` con una respuesta con la forma de [`docs/api.md`](../api.md) y
  datos de prueba inventados: 3 pares con muchos reportes, 5 con posibles problemas y 92 normales. Para
  el aviso de estado viejo, `updatedAt` quedó 5 minutos atrás, más de los 3 del umbral, y esa captura se
  retomó con `main` en el commit `e5bdab4`.
- Ventanas de 390 × 844 px (teléfono; el formulario, 390 × 960 px) y de 1280 × 800 px (escritorio). La
  captura de estado en escritorio es la página entera (1280 × 3020 px) sin el botón flotante.
- El script de captura no está en el repositorio. Los PNG se cuantizaron a 128 colores.

## Pantalla de estado (R1, R4, R7)

![Pantalla de estado](estado.png)

- Cada par con reportes va en su propia tarjeta con su nivel: rojo para muchos reportes y amarillo
  para posibles problemas.
- Los pares sin reportes se resumen en una sola tarjeta verde. Son la mayoría de los 100 pares, y
  una tarjeta por cada uno haría la pantalla demasiado larga para leerla en 5 segundos (R7).
- Un enlace "Ver todos los pares" muestra la lista completa para quien busca un par en particular.
- Cada tarjeta muestra el `message` de la API tal cual: "N personas reportan problemas con…". Nunca
  dice que un banco está caído (R4).
- Abajo, la hora de la última actualización.

## Formulario de reporte (R2, R7)

![Formulario de reporte](reporte.png)

- Todo en una sola pantalla, sin indicador de pasos: con mala señal, cada pantalla extra es una
  espera más.
- Las preguntas son neutrales ("¿De qué banco sale el pago?" y "¿A qué banco llega el pago?"), para
  que sirvan a quien paga y también al comercio que recibe el pago.
- Qué pasó se elige entre cuatro botones, uno por tipo de falla: el pago no sale, sale pero no
  llega, la app da error y el punto de venta falla.
- Un botón grande "Enviar reporte". No hay que escribir nada: se completa con una mano.
- Al enviar se muestra "Gracias, recibimos tu reporte".

## Detalle por banco (R3, Corte 2)

![Detalle por banco](detalle.png)

- Se abre al tocar un banco y muestra las últimas 24 horas (R3).
- Dos secciones: los pagos que salen de ese banco y los que llegan a él.
- Debajo, cuántos reportes hay de cada tipo de falla.

## En todas las pantallas

- El botón "Reportar un problema" queda fijo abajo, donde llega el pulgar.

## Pregunta abierta para #25

Los colores de nivel salen del cálculo de los últimos 15 minutos. Como el detalle muestra 24 horas,
falta decidir si esa pantalla muestra colores o solo conteos. Se decide al programarla en el
Corte 2.
