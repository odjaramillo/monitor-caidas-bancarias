import { PUBLIC_API_URL, PUBLIC_TURNSTILE_SITE_KEY } from '$app/env/public';
import { createReportForm } from '#lib/report.js';
import { createHumanCheck } from '#lib/turnstile.js';
import type { PageLoad } from './$types';

// The form needs nothing from the API to show, so the build saves it complete for the CDN.
// It is on screen before the JavaScript arrives, which helps with a weak signal (R7).
// The invisible check starts in the browser, when the page mounts (#27).
export const load: PageLoad = () => {
  const check = createHumanCheck(PUBLIC_TURNSTILE_SITE_KEY);
  return { check, form: createReportForm(PUBLIC_API_URL, fetch, undefined, check.take) };
};
