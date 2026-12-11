# Observabilidad: el panel de métricas

Este documento explica cómo se mide la API y cómo abrir el panel (#44, D30). Los logs y los errores
están en [Arquitectura](arquitectura.md#errores-y-logs). El monitor de `/health` es Better Stack (#43).

El panel responde, sin interpretar nada, las seis preguntas del issue:

| Criterio del issue         | Serie de `GET /metrics`                                                                     | Consulta del panel                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Reportes por minuto        | `mcb_http_requests_total{route="/reports",method="POST",status="201"}`                      | `sum(rate(...[$__rate_interval])) * 60`                                                                             |
| Latencia p95               | `mcb_http_request_duration_seconds` (histograma por método y ruta)                          | `histogram_quantile(0.95, sum by (le, route) (rate(..._bucket[$__rate_interval])))`                                 |
| Tasa de errores            | `mcb_http_requests_total{status=~"5.."}`                                                    | Respuestas 5xx entre todas las respuestas                                                                           |
| Tasa de 429                | `mcb_http_requests_total{route="/reports",method="POST",status="429"}`                      | Respuestas 429 entre los `POST /reports`                                                                            |
| Aciertos de caché          | `mcb_status_cache_lookups_total{result="hit"\|"miss"}`                                      | Aciertos entre las peticiones de `GET /status` que llegan a la API. Ver "Qué no ve la API"                          |
| Atraso del worker          | `mcb_status_age_seconds` y `mcb_status_passes_total{result="ok"\|"error"}`                  | Segundos desde que el worker guardó el estado que sirve `/status`, y las pasadas fallidas                           |
| Uso del pool de conexiones | `mcb_db_pool_connections{state="total"\|"idle"\|"waiting"}` y `mcb_db_pool_max_connections` | Conexiones en uso (abiertas menos libres), libres, peticiones que esperan una conexión, y el máximo (`DB_POOL_MAX`) |

![El panel durante una corrida local de 105 s](observabilidad-panel.png)

Figura 1. El panel en una corrida local de 105 s con la API sobre PostgreSQL y Redis locales. Se fijó
`RATE_LIMIT_IP_MAX=250` para ver el límite: la API aceptó 250 reportes y rechazó 582 con 429, y
respondió 208 lecturas de `/status`, sin ningún 5xx. Las ráfagas de 12 reportes a la vez hicieron que
el pool abriera sus 10 conexiones, y ninguna petición esperó una. Es una máquina de desarrollo, no
una medición de producción.

## Abrir el panel en local

Necesita Docker. La API y PostgreSQL corren como siempre (README, "Cómo empezar").

1. Levanta la base y la API desde la raíz del repositorio:
   `docker compose up -d --wait postgres` y `pnpm --filter api dev`. La API escucha en el puerto 3000.
   Fuera de producción `/metrics` está abierta, así que no hace falta ninguna variable más.
2. Levanta Prometheus y Grafana: `cd tooling/observabilidad && docker compose up -d`.
3. Abre http://localhost:3001. El panel "Monitor de caídas bancarias: API" es la página de inicio y
   se ve sin iniciar sesión. Para editar, el usuario es `admin` y la contraseña, `admin`. Son valores
   locales: los puertos solo escuchan en `localhost`.
4. Comprueba que Prometheus lee la API en http://localhost:9090/targets: el estado debe ser `UP`.
   Si la API no escucha en el 3000, cambia el puerto en `prometheus/prometheus.yml`.
5. Genera tráfico: envía reportes desde el formulario, o ejecuta
   `curl -s -o /dev/null -X POST localhost:3000/reports -H 'content-type: application/json' -H "x-device-id: $(uuidgen)" -d '{"origin":"banesco","destination":"mercantil","type":"no_sale"}'`
   varias veces. Los límites (#30) frenan una IP a los 60 reportes por 15 minutos: de ahí sale el 429.
6. Para parar: `docker compose down` conserva los datos de las gráficas y `docker compose down -v`
   los borra.

Las imágenes están fijadas en `tooling/observabilidad/compose.yaml` (Prometheus 3.16.0 y Grafana
13.4.0). `docker compose config -q` valida el archivo sin levantar nada.

## Ver la API desplegada

El mismo tablero sirve con la API de Render. Hace falta el token, porque en producción `/metrics` no
existe sin él.

1. En Render, define `METRICS_TOKEN` con un valor de al menos 16 caracteres (por ejemplo, el de
   `openssl rand -hex 24`) y espera el despliegue. Guarda el valor en el gestor de contraseñas del
   equipo (D13).
2. **Con el Prometheus local.** Cambia el `scrape_configs` de `prometheus/prometheus.yml` así, con el
   token solo en un archivo `metrics-token` junto a él, montado en `/etc/prometheus/metrics-token` por
   `compose.yaml`. El archivo del token no se versiona:

   ```yaml
   scrape_configs:
     - job_name: api
       scheme: https
       scrape_interval: 15s
       static_configs:
         - targets: ['monitor-caidas-bancarias.onrender.com']
       authorization:
         credentials_file: /etc/prometheus/metrics-token
   ```

3. **Con Grafana Cloud.** Se probó el 2026-12-11 y lee la API desplegada. Los pasos:
   1. En Connections, Add new connection, busca Metrics Endpoint y abre Configuration details.
   2. Escribe el nombre del job (`mcb-api`), la URL `https://monitor-caidas-bancarias.onrender.com/metrics`
      (solo https y sin redirecciones), el intervalo de 1 minuto, que es el valor por defecto, y la
      autenticación Bearer con el valor de `METRICS_TOKEN`, sin escribir la palabra «Bearer». Con la URL vacía,
      «Test Connection» da un error genérico. Si Render dormía, despiértala con `GET /health` antes de probar.
      Guarda el job.
   3. En Explore, con la fuente `grafanacloud-<pila>-prom` y no `grafanacloud-usage`, la consulta
      `mcb_http_requests_total` devuelve series con `scrape_job="mcb-api"`.
   4. Importa `tooling/observabilidad/grafana/dashboards/api.json` en Dashboards, New, Import, y elige esa
      fuente. El tablero usa una variable de fuente de datos y no filtra por `job`, así que no hace falta
      editarlo.

   Lo que se vio en esa prueba: latencia p95, tasa de errores y atraso del worker, con datos de la API
   desplegada. Reportes por minuto, tasa de 429 y aciertos de la copia en memoria no tenían datos en ese
   momento: todavía no había series de `POST /reports` ni de 429, que nacen con la primera petición. La
   cuenta estaba en la prueba de 14 días de un plan de pago. Según su página de precios, el plan gratuito
   permite 10 000 series activas y 14 días de retención, y la API genera unas 70. No se comprobó que el job
   siga leyendo cuando termine la prueba.

## Quién puede leer `/metrics`

Los números son agregados, pero son tráfico real de un servicio público. Por eso:

| Entorno                                                    | `METRICS_TOKEN`               | `GET /metrics`                                                |
| ---------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------- |
| Desarrollo y pruebas (`NODE_ENV` distinto de `production`) | sin definir                   | Abierta                                                       |
| Producción (la imagen fija `NODE_ENV=production`)          | sin definir                   | No existe: responde 404, como cualquier ruta desconocida      |
| Cualquiera                                                 | definido, 16 o más caracteres | Exige `Authorization: Bearer <token>`. Sin él o con otro, 401 |

Un token de menos de 16 caracteres detiene el arranque, y el mensaje nunca imprime el valor. La API
compara el token por su hash SHA-256 con `timingSafeEqual`, así que el tiempo de la respuesta no dice
cuántos caracteres acertó quien prueba. La respuesta lleva `Cache-Control: no-store`.

## Qué contiene, y qué nunca

- **Solo agregados.** Contadores, un histograma y cuatro medidores. Ninguna etiqueta lleva un reporte,
  un banco, un tipo de falla, un dispositivo, una IP ni una URL con datos.
- **Cardinalidad acotada.** Las etiquetas son el método, el patrón de la ruta (`/reports`, no la URL
  pedida), el código de respuesta, un resultado y un estado del pool. Una petición que no coincide con
  ninguna ruta cuenta como `unmatched`, así que un escaneo de URLs al azar no crea series. Con las
  rutas de hoy son unas 70 series. Cada ruta nueva suma 12 por el histograma.
- **La lectura no se cuenta.** Las peticiones a `/metrics` no entran en los contadores ni en la
  latencia, para que el intervalo de lectura no pese en el p95.
- **Un reinicio pone los contadores en cero.** Viven en la memoria del proceso. Prometheus lo trata
  como un reinicio de contador, y las consultas con `rate` lo toleran.
- **Costo.** El gancho de cada respuesta hace un par de búsquedas en un mapa y suma un contador:
  unos 0,6 a 0,9 microsegundos por petición en una medición puntual de un millón de llamadas, con la
  máquina cargada. Una petición completa tarda cientos de microsegundos. Generar la respuesta de
  `/metrics` tarda unos milisegundos y pesa unos 5 KB. No consulta PostgreSQL.

## Qué no ve la API

- **La CDN de Vercel.** `GET /status` pasa por `/api/status`, y la CDN guarda la respuesta 10 s (D26).
  La API solo cuenta las peticiones que llegan hasta ella, que son las que la CDN no pudo responder.
  Los aciertos de la CDN no llegan a la API, así que no hay forma de contarlos desde aquí. Su cifra
  está en el panel de uso de Vercel, que este panel no integra.
- **Qué significa entonces "aciertos de caché".** Es la copia en memoria del worker: un acierto es un
  `GET /status` que esa copia respondió, y un fallo es uno que llegó antes de la primera pasada del
  worker (responde 503). Casi siempre vale 100 %. Sirve para ver reinicios y arranques en frío, no
  para medir la CDN. Para estimar lo que absorbe la CDN, compara las peticiones por segundo que llegan
  a `/status` (la segunda serie de esa gráfica) con la carga que genera la prueba: con la CDN activa
  deberían quedar cerca de una por cada 10 s por región, sin importar cuánta gente mire.
- **El tiempo del navegador.** La latencia es el tiempo dentro de la API, desde que recibe la petición
  hasta que termina de enviar la respuesta. No incluye la red, la CDN ni el tiempo de despertar de
  Render.
- **Varias instancias.** Cada instancia expone lo suyo, y Prometheus las separa por `instance`. Las
  consultas del tablero suman o toman el máximo entre instancias.

## Archivos

| Archivo                                              | Para qué sirve                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------- |
| `apps/api/src/prometheus.ts`                         | Escribe el formato de texto de Prometheus: contador, histograma y medidor |
| `apps/api/src/metrics.ts`                            | Define las series, el gancho de cada respuesta y la ruta `/metrics`       |
| `tooling/observabilidad/compose.yaml`                | Prometheus y Grafana en local                                             |
| `tooling/observabilidad/prometheus/prometheus.yml`   | Lee la API cada 5 s                                                       |
| `tooling/observabilidad/grafana/provisioning/`       | Registra la fuente de datos y el tablero al arrancar Grafana              |
| `tooling/observabilidad/grafana/dashboards/api.json` | El tablero, que también se importa en Grafana Cloud                       |
