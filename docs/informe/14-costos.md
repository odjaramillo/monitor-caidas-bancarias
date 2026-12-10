# 14. Servicios usados, planes gratuitos y estimación de costos si crece

> **Autor:** Ivifer Pita  
> **Estado:** Borrador

## 14.1 Servicios en producción (hoy)

| Pieza                          | Plataforma           | Modelo | Plan gratuito    | Límite relevante                                                        | Costo actual |
| ------------------------------ | -------------------- | ------ | ---------------- | ----------------------------------------------------------------------- | ------------ |
| Frontend (estático)            | Vercel               | PaaS   | Hobby            | 100 GB BW/mes; solo uso no comercial                                    | $0           |
| API + Worker (Docker)          | Render               | PaaS   | Free Web Service | 512 MB RAM; se duerme 15 min sin tráfico; ~1 min despertar; 5 GB BW/mes | $0           |
| PostgreSQL                     | Supabase             | DBaaS  | Free             | 500 MB; pool 15 conexiones; pausa 7 días sin uso                        | $0           |
| Redis (caché, límites, stream) | Upstash              | DBaaS  | Free             | 500k comandos/mes; 256 MB                                               | $0           |
| CAPTCHA invisible              | Cloudflare Turnstile | SaaS   | Free             | 1M verificaciones/mes                                                   | $0           |
| Errores (API)                  | Sentry               | SaaS   | Developer        | 5k eventos/mes; 30 días retención                                       | $0           |
| Errores (Browser)              | Sentry               | SaaS   | Developer        | 5k eventos/mes                                                          | $0           |
| Monitor / Uptime               | Better Stack         | SaaS   | Free             | 10 monitores c/ 30 s; página de estado pública                          | $0           |
| CI/CD                          | GitHub Actions       | SaaS   | Free (público)   | 2000 min/mes; runners Ubuntu                                            | $0           |
| DNS / CDN                      | Vercel               | PaaS   | Incluido         | —                                                                       | $0           |

**Total mensual actual: $0**

> **Nota:** El monitor de Better Stack consulta `/health` cada 30 s para mantener la API despierta. Usa ~744 de las 750 horas gratuitas/mes de Render. Ese es el costo operativo de la decisión de no pagar un segundo servicio.

## 14.2 Límites actuales y cuellos de botella

| Recurso             | Límite gratis       | Uso estimado hoy            | Margen   |
| ------------------- | ------------------- | --------------------------- | -------- |
| Render CPU/RAM      | 1 instancia, 512 MB | Baja (picos en quincena)    | Medio    |
| Supabase conexiones | Pool 15             | Worker (1) + API (≤10)      | Bajo     |
| Upstash comandos    | 500k/mes            | ~50k/mes (límites + stream) | Alto     |
| Vercel BW           | 100 GB/mes          | < 1 GB/mes                  | Muy alto |
| Sentry eventos      | 5k/mes              | < 100/mes                   | Muy alto |
| Turnstile           | 1M/mes              | < 1k/mes                    | Muy alto |

**Cuellos de botella en orden (propuesta, sección 7):**

1. CPU del plan gratuito de Render (1 instancia)
2. Pool de 15 conexiones de Supabase
3. Cuota de comandos de Upstash
4. 5 GB BW de Render

## 14.3 Plan ante 100× más tráfico (propuesta, sección 7)

### Estrategia: las lecturas no tocan la API

- **CDN de Vercel** cachea `GET /status` 10 s → miles de lecturas/s resueltas en edge
- API solo ve escrituras (reportes) y cache misses

### Reportes a Redis, no a PostgreSQL

- API escribe a stream Redis (O(1), sin conexiones PG)
- Worker consume por lotes y guarda en PostgreSQL
- Redis aguantaría 100× comandos antes de saturar (plan pagado Upstash ~$0.50/M comandos)

### API sin estado = escalabilidad horizontal

- Render permite agregar instancias (plan pagado)
- Cada instancia comparte Redis + PostgreSQL
- Worker sigue en una instancia (leader election futura si hace falta)

### Particionado de datos

- Tabla `reports` particionada por mes (ya implementado en migraciones)
- Purga automática a 30 días (retención MVP)

### Estimación de costos a 100× (aprox.)

| Servicio           | Plan necesario                | Costo estimado/mes |
| ------------------ | ----------------------------- | ------------------ |
| Render             | Starter ($7) o Standard ($25) | $7–25              |
| Supabase           | Pro ($25)                     | $25                |
| Upstash            | Pay-as-you-go                 | ~$5–10             |
| Vercel             | Pro ($20) si >100 GB BW       | $0–20              |
| Sentry             | Team ($26) si >5k errores     | $0–26              |
| Better Stack       | Free cubre 10 monitores       | $0                 |
| **Total estimado** |                               | **$37–86/mes**     |

> **Supuestos:** 500 req/s sostenidas, 10k reportes/min en pico, 10 GB BW/mes, retención 30 días. No incluye tiempo de desarrollo ni soporte.

## 14.4 Respaldo sin tarjeta de crédito (D13, #53)

| Opción              | Evaluación                                                                                                           | Resultado                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Azure for Students  | $100/estudiante; requiere correo UCAB válido                                                                         | **Descartado**: no calificamos con correo UCAB (verificado 20-10-2026) |
| AWS Credits         | Requieren tarjeta internacional                                                                                      | No disponible                                                          |
| GitHub Student Pack | Incluye algunos créditos                                                                                             | No cubre Render/Supabase/Upstash directamente                          |
| **Decisión**        | Operar 100% en tiers gratuitos; monitorear uso; migrar a planes pagados solo si el proyecto continúa tras la materia | **Actual**                                                             |

## 14.5 Conclusiones de costos

1. **Hoy el proyecto cuesta $0/mes** usando exclusivamente tiers gratuitos de servicios gestionados.
2. **La arquitectura está diseñada para escalar sin reescribir**: CDN absorbe lecturas, Redis absorbe escrituras, API stateless.
3. **El salto a planes pagados es gradual y predecible**: cada servicio tiene pricing lineal (por comando, GB, instancia).
4. **Riesgo principal**: dependencia de tiers gratuitos que pueden cambiar (ej. Render durmiendo, Supabase pausando). Mitigado con monitor externo (Better Stack) y diseño degradado (fallbacks en sección 7 de la propuesta).

---

_Este documento forma parte del informe técnico final (E16). Se genera a PDF junto con las demás secciones._
