import { PUBLIC_API_URL, PUBLIC_STATUS_URL } from '$app/env/public';
import { parseBankId } from '#lib/banks.js';
import { createStatusScreen, statusUrl, type StatusScreen } from '#lib/status.js';
import type { PageLoad } from './$types';

// The build saves an empty page for the CDN. The browser asks GET /status when the page opens,
// so every visitor gets the same file and the latest status.
export const ssr = false;

// One screen for the whole visit. A new bank changes ?banco= and runs this load again: the same
// screen keeps the status on screen, with no loading state and no new request.
let screen: StatusScreen | undefined;

// The load does not wait for the API. The page renders at once and asks for the status itself.
// An unknown ?banco= gives no bank: the page then asks the person to choose one.
export const load: PageLoad = ({ url }) => {
  screen ??= createStatusScreen(statusUrl(PUBLIC_API_URL, PUBLIC_STATUS_URL));
  return { screen, banco: parseBankId(url.searchParams.get('banco')) };
};
