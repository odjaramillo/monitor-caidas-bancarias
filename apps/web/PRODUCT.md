# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Merchants (primary).** A shop owner or cashier in Venezuela. A customer shows an "operación exitosa" screen, but the money has not arrived. Standing at the counter, with the customer waiting, the merchant opens the monitor on a phone and must decide in about two seconds: hand over the goods, wait, or ask for another payment method.
- **Payers.** The money left their account and did not arrive. They want to know whether to retry, wait, or pay from another bank.
- **Evaluators.** The UCAB course "Computación en la Nube" (Prof. Jorge Rojas) evaluates the product in a live defense on a desktop and a projector (15-16 Dec 2026). The screen must read well at that scale too.

## Product Purpose

When a payment between banks fails, nobody knows whether the problem is in the origin bank, the destination bank, or the clearing house (Cámara de Compensación Electrónica del BCV). The monitor shows it from what users report: each person reports in one tap which pair failed, and a worker gives each of the 100 origin → destination pairs a level every 30 seconds. Success: the person at the counter knows, at a glance, whether their pair has reports right now.

## Positioning

It reports by bank pair (origin → destination), not by bank. That is the only way to tell "my bank works but the destination does not" from a clearing-house failure. Nothing official publishes this.

## Operating Context

- Paydays (quincena, the 15th and the last day of the month) concentrate failures and traffic.
- The phone at the counter is the real scene: one hand, outdoor light, slow mobile data.
- The same screens appear on a desktop and a projector during the course defense.
- No account: reporting needs no login. One report per device, pair and 15 minutes.

## Capabilities and Constraints

- Screens: status (all 100 pairs), report form (`/reportar`). Planned: bank detail with the last 24 hours and the most affected pairs (R3), a 10×10 origin → destination matrix, a stale-status notice. The report form carries an invisible Cloudflare Turnstile check (#27).
- Levels: `normal`, `posibles_problemas`, `muchos_reportes` (labels: Normal, Posibles problemas, Muchos reportes).
- 10 banks: see `apps/web/src/lib/banks.ts`.
- Static SvelteKit site on Vercel; the API sleeps on Render's free plan, so the first load can take tens of seconds.
- **Legal constraint (R4).** The screen never says a bank is down ("caído"). It says how many people report problems. Article 226 of the Ley de Instituciones del Sector Bancario punishes spreading unconfirmed news about a bank.

## Brand Commitments

- Name: "Monitor de caídas bancarias". The look is the soft "tubería de pago" design: logo, palette, and Ubuntu type are in `DESIGN.md`.
- Voice: sober, like a public-service status page. Clear data, no alarmism, no slang. Spanish (Venezuela).

## Evidence on Hand

- Real incident: on 15-05-2026 Banesco, Mercantil, BDV, Provincial and Banco Plaza failed at once on a payday (docs/propuesta.md, section 2).
- Sketches: docs/bocetos/ (estado.png, reporte.png, detalle.png).
- No testimonials, user counts, or partnerships exist. Do not invent them.

## Product Principles

1. Answer "does my pair have reports right now?" before anything else.
2. Report counts, never verdicts (R4).
3. Work on a phone at the counter first; scale up for the desktop and the projector.
4. Show how fresh the data is; a stale status must look stale.
5. Reporting takes one tap and no account.

## Accessibility & Inclusion

- Level is always text as well as colour (existing rule in the status screen).
- Readable in daylight on a phone: high contrast, large touch targets (44 px).
- Light ground, dark text. Most users work in daytime, often at a counter near a window or outside, so a dark theme would make the screen harder to read. This is a usability reason, not a taste choice (Oscar, 2026-12-09).
