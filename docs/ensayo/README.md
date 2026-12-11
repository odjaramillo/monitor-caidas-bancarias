# Ensayo de la defensa

Material para ensayar el segundo corte (#48) y la defensa final (#67). El profesor puede pedir logs,
auditar el pipeline, simular fallos o hacerle cualquier pregunta a cualquier integrante. El 40 % de la
nota de cada entrega es dominio individual (enunciado, p. 7).

| Archivo                                                    | Para qué sirve                                                                              |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [preguntas-por-componente.md](preguntas-por-componente.md) | Preguntas probables por pieza, con la respuesta del repositorio y su fuente                 |
| [simulacion-de-fallos.md](simulacion-de-fallos.md)         | Comandos para mostrar los logs, el pipeline y qué pasa si cae Redis, PostgreSQL o el worker |
| [hoja-de-defensa.md](hoja-de-defensa.md)                   | Orden, tiempos y quién explica cada pieza el 15 y el 16 de diciembre                        |
| [guion-de-la-demo.md](guion-de-la-demo.md)                 | Pasos con tiempos de la demo en vivo, la quincena simulada y el plan si algo externo falla  |

## Cómo ensayar

1. Reúnanse los cinco. Cada uno corre [la simulación de fallos](simulacion-de-fallos.md) en su máquina,
   de principio a fin, sin mirar la respuesta.
2. Por turnos, uno hace las preguntas del [banco](preguntas-por-componente.md) a otro, de un bloque que
   no sea el suyo. Las seis preguntas del enunciado las responde cada integrante.
3. Una pregunta sin respuesta, o con una respuesta que el repositorio no respalda, se abre como issue con
   el título `Pregunta sin respuesta: <la pregunta>`. Se resuelve antes de la defensa y, si el repositorio
   no lo decía, se agrega al documento que corresponda.
4. Cronometren la presentación completa de la [hoja de defensa](hoja-de-defensa.md). Debe durar menos de 15 minutos.
5. Anoten el resultado en la tabla de abajo, en un PR.

## Registro del ensayo

Lo llena el equipo después de cada ensayo. Las casillas están vacías porque el ensayo con los cinco
integrantes todavía no se registra aquí.

| Integrante        | Pieza                  | Logs | Pipeline | Cae la base o Redis | Seis preguntas | Fecha |
| ----------------- | ---------------------- | ---- | -------- | ------------------- | -------------- | ----- |
| Oscar Jaramillo   | Plataforma y operación | [ ]  | [ ]      | [ ]                 | [ ]            |       |
| Fernando Liendo   | Worker y detección     | [ ]  | [ ]      | [ ]                 | [ ]            |       |
| Luis Torres       | API e ingesta          | [ ]  | [ ]      | [ ]                 | [ ]            |       |
| Juan Brillembourg | Datos y caché          | [ ]  | [ ]      | [ ]                 | [ ]            |       |
| Ivifer Pita       | Frontend               | [ ]  | [ ]      | [ ]                 | [ ]            |       |

## Qué cubre cada issue

- **#48, segundo corte.** El criterio "cada integrante muestra los logs, el pipeline y qué pasa si cae la base
  o la caché" se ensaya con la [simulación de fallos](simulacion-de-fallos.md). Las preguntas sin respuesta
  quedan como issues. El criterio sobre `git shortlog -sn HEAD` se comprueba con ese comando: el 2026-12-10
  lista a los cinco integrantes (Oscar Jaramillo aparece con dos nombres de autor, `odjaramillo` y `Oscar Jaramillo`).
- **#67, defensa final.** El ensayo completo con los cinco y las seis preguntas del enunciado sobre el sistema
  final. Las respuestas con [PENDIENTE] se actualizan cuando se integre el trabajo del que dependen.

Estos documentos preparan el ensayo. No lo reemplazan: el issue se cierra cuando los cinco lo hacen y queda
registrado arriba.
