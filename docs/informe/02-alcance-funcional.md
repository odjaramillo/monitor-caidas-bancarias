# 2. Alcance funcional

> **Autor:** Ivifer Pita  
> **Estado:** Borrador

## 2.1 Funciones incluidas (MVP)

| ID  | Función                  | Descripción                                                                                                                        | Corte | Estado    |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ----- | --------- |
| R1  | Estado por par de bancos | 100 pares origen → destino con nivel `normal` / `posibles_problemas` / `muchos_reportes`, comparando 15 min vs línea base por hora | 1, 2  | Parcial   |
| R2  | Reportar en un toque     | Origen, destino, tipo de falla; sin cuenta; límite 1 reporte/dispositivo/par/15 min                                                | 1, 2  | Parcial   |
| R3  | Detalle por banco        | 24 h como origen/destino + pares más afectados                                                                                     | 2     | Parcial   |
| R4  | Texto legal              | Nunca "banco caído"; solo conteo de reportes                                                                                       | 1     | Hecho     |
| R5  | Límites y CAPTCHA        | Límite dispositivo/IP + 429; CAPTCHA invisible (Turnstile)                                                                         | 2     | Parcial   |
| R6  | Resiliencia              | Funciona si cae PostgreSQL, Redis, worker o CAPTCHA                                                                                | 2     | Parcial   |
| R7  | Rendimiento              | < 5 s en 3G lenta, teléfono                                                                                                        | 1     | Parcial   |
| R8  | Prueba de carga          | k6: 5→500 lecturas/s y 50 reportes/s en 10 min, 1 banco caído                                                                      | 2     | Pendiente |

### R1 — Estado por par de bancos (en producción)

- Worker recalcula cada 30 s desde PostgreSQL
- CDN de Vercel cachea `GET /status` 10 s (D26)
- Niveles basados en reportes 15 min vs línea base por hora (3 días de historial)
- Pantalla muestra: pares con reportes ahora, "Tu banco" (entrada/salida), matriz 10×10
- Refresh automático cada 30 s; aviso naranja a 3 min sin actualizar

### R2 — Reportar (en producción)

- POST `/reports` con validación JSON Schema
- Límites: 1 reporte/dispositivo/par/15 min (deviceId en localStorage) + 60 reportes/IP/15 min (Redis)
- Respuesta 429 con `Retry-After` al pasar límites
- CAPTCHA Turnstile en Corte 2 (#27)

### R3 — Detalle por banco (parcial)

- Vista por `?banco=<id>` usa datos de `GET /status` (últimos 15 min)
- Entrada: pagos que llegan al banco (es destino)
- Salida: pagos que salen del banco (es origen)
- Historial 24 h requiere endpoint API nuevo (#29)

### R4 — Texto legal (hecho)

- Mensajes de API y UI: "N personas reportan problemas con pagos de X a Y en los últimos 15 minutos"
- Nunca "caído", "falla", "down", "offline" aplicado a un banco
- Verificado en tests automatizados (`page.test.ts`)

### R5 — Límites (parcial: CAPTCHA pendiente)

- Device: 1 reporte / 15 min / par (localStorage + Redis)
- IP: 60 reportes / 15 min (Redis)
- 429 + `Retry-After` headers
- Turnstile: token verificado en API antes de guardar (#27)

### R6 — Resiliencia (parcial)

| Componente cae | Comportamiento                                                                       |
| -------------- | ------------------------------------------------------------------------------------ |
| PostgreSQL     | Reportes a stream Redis; estado servido desde Redis; aviso "historial no disponible" |
| Redis          | API escribe directo a PostgreSQL; límite IP más estricto; estado 30 s en memoria     |
| Worker         | Estado deja de actualizar; pantalla naranja a 3 min; reportes esperan en stream      |
| CAPTCHA        | Deja pasar con límite más bajo; registra error                                       |
| Avalancha      | Límites + CAPTCHA + 429                                                              |

### R7 — Rendimiento (parcial)

- Teléfono simulado 3G: estado en ~3 s (API falsa, 100 pares, PR #98)
- Formulario en ~0.5 s (API + PostgreSQL local, PR #103)
- **Pendiente:** medir contra versión desplegada

### R8 — Prueba de carga (pendiente)

- k6: ramp 5→500 lecturas/s + 50 reportes/s en 10 min
- 1 banco simulado caído
- Métricas: p95 latencia, tasa errores, 429 rate, cache hits, worker lag, pool usage
- Issue #45, #66

## 2.2 Exclusiones (fuera del MVP)

| Función                             | Decisión         | Issue |
| ----------------------------------- | ---------------- | ----- |
| Cuentas de usuario                  | No               | D11   |
| Comentarios en reportes             | No               | —     |
| App móvil nativa                    | No               | D11   |
| Alertas Telegram/WhatsApp           | No               | D11   |
| Sondas automáticas a webs de bancos | No               | D22   |
| Imagen Open Graph por banco         | No               | #160  |
| Compartir nativo (Web Share API)    | **Sí (Corte 2)** | #160  |

## 2.3 Casos de uso principales

| Actor              | Objetivo                        | Flujo                                                                                                                            |
| ------------------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Comercio           | Saber si entrega mercancía      | 1. Abre monitor → 2. Ve matriz / "Tu banco" → 3. Si hay reportes en su banco destino, espera o pide otro método                  |
| Quien paga         | Decidir reintentar / otro banco | 1. Abre monitor → 2. Elige su banco en "Tu banco" → 3. Ve entrada y salida → 4. Si salida tiene reportes, paga desde otro origen |
| Usuario cualquiera | Reportar falla                  | 1. Toca "Reportar" → 2. Elige origen, destino, tipo → 3. Envía (CAPTCHA si aplica) → 4. Ve confirmación                          |
| Usuario cualquiera | Compartir estado                | 1. Elige banco en "Tu banco" → 2. Toca "Compartir" → 3. Menú nativo (móvil) o clipboard (desktop)                                |

## 2.4 Reglas de negocio clave

1. **Un reporte por dispositivo, par de bancos, ventana de 15 min** (deviceId persistente en localStorage)
2. **Línea base por hora**: promedio móvil de 3 días para esa hora del día
3. **Umbrales (D19/D20):**
   - `normal`: 0 reportes en 15 min / < 2× base por hora
   - `posibles_problemas`: 1–4 reportes / 2× base por hora
   - `muchos_reportes`: ≥5 reportes / 4× base por hora
4. **Nunca afirma caída**: solo conteos de reportes (R4, art. 226 LISB)
5. **Caché CDN 10 s** en `GET /status` (Vercel rewrite `/api/status` → API `/status`)

---

_Este documento forma parte del informe técnico final (E16). Se genera a PDF junto con las demás secciones._
