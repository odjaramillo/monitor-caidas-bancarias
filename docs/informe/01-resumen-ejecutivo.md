# 1. Resumen ejecutivo

> **Autor:** Ivifer Pita  
> **Estado:** Borrador

## 1.1 Problema

Las fallas bancarias en Venezuela son frecuentes y se concentran en los días de pago (quincenas). La gente se entera por X, no por los canales oficiales de los bancos. El 15-05-2026 fallaron a la vez Banesco, Mercantil, BDV, Provincial y Banco Plaza en plena quincena, y Banco Plaza atribuyó la falla a la Cámara de Compensación Electrónica (CCE) del BCV.

Cuando la app del banco no abre, la falla se ve sola. Las fallas que **no** se ven son otras: el pago sale y no llega, el banco propio funciona pero el de destino no, o la falla está en la CCE. Desde la app del banco eso no se distingue.

No existe ningún servicio dedicado a fallas de bancos venezolanos. Las alternativas actuales (X, notas de prensa, canales oficiales, Downdetector) no resuelven el problema: llegan tarde, no cubren el sector o no distinguen dónde está la falla.

## 1.2 Usuarios objetivo

- **Comercio (usuario principal):** un cliente muestra "operación exitosa" y el dinero no llega. Debe decidir si entrega la mercancía, espera o pide otro método de pago.
- **Quien paga:** el pago salió de su cuenta y no llegó. Quiere saber si reintenta, espera o paga desde otro banco.

## 1.3 Solución

Monitor de caídas bancarias: una aplicación web que muestra, en tiempo real, en qué tramo se rompe un pago entre bancos en Venezuela (banco de origen, banco de destino o CCE), a partir de reportes de los propios usuarios.

La aplicación responde la pregunta **"¿dónde se rompe este pago y qué hago ahora?"** en menos de 5 segundos, en un teléfono con mala señal.

### Funciones del MVP

1. **Estado por par de bancos:** para cada combinación origen → destino (100 pares con 10 bancos), muestra normal / posibles problemas / muchos reportes, comparando los últimos 15 minutos con lo habitual a esa hora.
2. **Reportar en un toque:** banco de origen, banco de destino y qué pasó (no sale, sale y no llega, error en app, punto de venta). Sin cuenta. Máximo un reporte por dispositivo, par y ventana de 15 min.
3. **Detalle por banco:** reportes de las últimas 24 h como origen y como destino, y pares más afectados.

### Principio legal (R4)

La aplicación **nunca dice "el banco está caído"**. Dice: _"N personas reportan problemas con pagos de Banco X a Banco Y en los últimos 15 minutos"_. El artículo 226 de la Ley de Instituciones del Sector Bancario castiga difundir noticias no confirmadas sobre un banco.

## 1.4 Arquitectura y modelo cloud

Monolito con worker en un solo contenedor Docker (Render), sin Kubernetes ni microservicios:

| Pieza             | Plataforma            | Modelo | Plan                  |
| ----------------- | --------------------- | ------ | --------------------- |
| Frontend          | Vercel                | PaaS   | Hobby (estático, CDN) |
| API + Worker      | Render                | PaaS   | Docker gratuito       |
| PostgreSQL        | Supabase              | DBaaS  | 500 MB, pool 15       |
| Redis / límites   | Upstash               | DBaaS  | 500k comandos/mes     |
| CAPTCHA           | Cloudflare Turnstile  | SaaS   | 1M verificaciones/mes |
| Errores / monitor | Sentry + Better Stack | SaaS   | Gratuito              |
| CI/CD             | GitHub Actions        | SaaS   | Público gratuito      |

**Costo actual: $0/mes.**

## 1.5 Estado del proyecto

- ✅ En producción desde 22-10-2026 (frontend Vercel, API Render)
- ✅ 5 integrantes con commits en `main`
- ✅ CI/CD completo con tests, lint, typecheck, Docker, gitleaks
- ✅ 100% cobertura en API y frontend
- ✅ Pruebas de mutación 100% (Stryker)
- ⏳ Prueba de carga k6 pendiente (#45)
- ⏳ Terraform para IaC pendiente (#63, #64)

---

_Este documento forma parte del informe técnico final (E16). Se genera a PDF junto con las demás secciones._
