# 5. Modelos cloud

Ninguna pieza usa IaaS: nadie del equipo administra un servidor, un sistema operativo ni una red. Cada plataforma se encarga de eso, y el equipo entrega código, una imagen o datos. Esta sección resume [Modelos de servicio](../arquitectura.md#modelos-de-servicio) de la arquitectura y el [README](../../README.md#modelos-de-servicio). Los límites de cada plan gratuito están en la sección 8 de la [propuesta](../propuesta.md#8-plataformas-y-costos).

PaaS es plataforma como servicio, DBaaS es base de datos como servicio y SaaS es software como servicio.

## Modelo de servicio de cada pieza

| Pieza               | Plataforma            | Modelo | Qué administra la plataforma                        | Qué administra el equipo                                                                                           | Por qué este modelo                                                                            |
| ------------------- | --------------------- | ------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Frontend            | Vercel Hobby          | PaaS   | Build, CDN, HTTPS y dominio                         | El código de SvelteKit                                                                                             | Los archivos estáticos servidos desde la CDN aguantan un pico de lecturas sin ejecutar código. |
| API y worker        | Render (Docker)       | PaaS   | Servidor, red, HTTPS, reinicios y logs              | El Dockerfile, el código y las variables                                                                           | Corre la imagen del equipo sin administrar una máquina. El plan gratuito cubre un servicio.    |
| Base de datos       | Supabase PostgreSQL   | DBaaS  | Instalación, parches y disponibilidad de PostgreSQL | El esquema, las consultas, los datos y sus respaldos: el plan gratuito no los incluye ([respaldo](../respaldo.md)) | Una base relacional administrada y gratuita para la fuente de verdad.                          |
| Límites de reportes | Upstash Redis         | DBaaS  | Servidor de Redis, persistencia y TLS               | Qué llaves se guardan y su tiempo de vida                                                                          | Cobra por comando y no hay un servidor que mantener. Ver la nota de abajo.                     |
| CAPTCHA             | Cloudflare Turnstile  | SaaS   | Todo el servicio                                    | La clave del sitio y la verificación                                                                               | Construir un CAPTCHA propio no tiene sentido para el problema.                                 |
| Errores y monitoreo | Sentry y Better Stack | SaaS   | Todo el servicio                                    | Qué se envía y qué alerta                                                                                          | El producto listo cuesta $0 en sus planes gratuitos.                                           |
| CI/CD               | GitHub Actions        | SaaS   | Las máquinas que corren cada job                    | Los workflows en [`.github/workflows/`](../../.github/workflows/)                                                  | Gratis en un repositorio público, junto al código (D6).                                        |

Redis sigue en la tabla porque el código lo soporta con `REDIS_URL` ([`config.ts`](../../apps/api/src/config.ts)). Según el issue #178, esa variable no está definida en Render, así que Upstash hoy no sirve a la aplicación en producción, y el issue decide quitar Redis del proyecto. Esa eliminación no está en `main`. [PENDIENTE: cuando #178 se integre, quitar la fila de Upstash. La integra el equipo.] Prometheus y Grafana no son una pieza de producción en Render: corren en local o en Grafana Cloud ([arquitectura](../arquitectura.md#componentes)).

## Modelo de despliegue: nube pública

Todas las piezas corren en plataformas públicas de terceros, compartidas con otros clientes y alcanzadas por internet: Vercel, Render, Supabase, Upstash, Cloudflare, Sentry, Better Stack y GitHub. No hay nube privada, centro de datos propio ni una parte local en producción. Supabase, Upstash y el servicio de Render están en la misma región, Oregon (`us-west-2`), para que cada consulta de la API a sus datos no cruce el país ([arquitectura](../arquitectura.md#diagrama), [`infra/terraform`](../../infra/terraform/README.md)).

Razones que constan en el repositorio:

- **Costo de $0.** Ningún integrante paga (D5). La propuesta descarta Render Starter ($7/mes) y los créditos de AWS, que piden tarjeta internacional. El respaldo sin tarjeta, Azure for Students, no aceptó al equipo (#53) ([propuesta](../propuesta.md#4-arquitectura)).
- **Nada que administrar.** Cada pieza es un servicio gestionado: el equipo no administra servidores, sistemas operativos ni redes. Por eso la tabla solo tiene PaaS, DBaaS y SaaS.
- **Una URL pública funcional** durante las revisiones, sin depender de `localhost` (E2 en [requisitos](../requisitos.md)).

El costo de esta elección está en los planes gratuitos: Render duerme el servicio tras 15 minutos sin tráfico y no cabe un segundo servicio gratuito ([decisiones](../decisiones.md), D5). El detalle de costos está en la sección 14.

[PENDIENTE: el enunciado y la propuesta no nombran el modelo de despliegue. «Nube pública» es la clasificación que sale de las plataformas usadas. El equipo debe confirmar que es la que defiende.]
