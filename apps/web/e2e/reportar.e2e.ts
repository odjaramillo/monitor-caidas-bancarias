import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './env.js';

interface StatusAnswer {
  updatedAt: string;
  pairs: { origin: string; destination: string; reports: number }[];
}

// Opens the status screen on one bank and returns the GET /status answer that the screen shows.
// The screen asks for the status once per load and again only after 30 seconds, so the answer
// and the screen agree.
async function openStatusScreen(page: Page, url: string): Promise<StatusAnswer> {
  const answer = page.waitForResponse(
    (response) => response.url() === `${API_URL}/status` && response.request().method() === 'GET'
  );
  await page.goto(url);
  const response = await answer;
  expect(response.status()).toBe(200);
  return (await response.json()) as StatusAnswer;
}

test('a report sent from /reportar appears on the status screen', async ({ page }) => {
  await page.goto('/reportar');
  await page.getByLabel('¿De qué banco sale el pago?').selectOption('Bancamiga');
  await page.getByLabel('¿A qué banco llega el pago?').selectOption('Banco Plaza');
  await page.getByLabel('El pago no sale').check();
  const saved = page.waitForResponse(
    (response) => response.url() === `${API_URL}/reports` && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Enviar reporte' }).click();
  expect((await saved).status()).toBe(201);
  // The API answers after the report is in the database. A count that starts later reads it.
  const savedAt = Date.now();
  await expect(page.getByRole('status')).toHaveText('Gracias, recibimos tu reporte.');

  // The window of 15 minutes can drop older reports at any moment, so the total is not fixed.
  // So the test waits for a count that started after the report was saved: it holds the report.
  // The worker counts again every second. Each attempt reloads the screen to ask for the status.
  // The screen opens on Bancamiga, so the pair is in its salida: the panel opens that list.
  // In CI the database is new, and no other test reports on Bancamiga → Banco Plaza. So there
  // a count of at least 1 comes from this report. A local rerun can find older reports there.
  await expect(async () => {
    const status = await openStatusScreen(page, '/?banco=bancamiga');
    expect(Date.parse(status.updatedAt)).toBeGreaterThanOrEqual(savedAt);
    const pair = status.pairs.find((p) => p.origin === 'bancamiga' && p.destination === 'plaza');
    expect(pair?.reports).toBeGreaterThanOrEqual(1);
    const reports = pair?.reports ?? 0;
    const who = reports === 1 ? '1 persona reporta' : `${reports} personas reportan`;

    const panel = page.getByRole('region', { name: 'Tu banco' });
    await panel.getByText('Salida', { exact: true }).click();
    // The pair is the open one, or a row that opens it. The row is a button with the bank name.
    const row = panel.getByRole('button', { name: /Banco Plaza/ });
    if (await row.isVisible()) await row.click();
    // An exact match, so "2 personas reportan" never matches "12 personas reportan".
    const open = panel.getByRole('group', { name: 'Pago de Bancamiga a Banco Plaza' });
    await expect(
      open.getByText(
        `${who} problemas con pagos de Bancamiga a Banco Plaza en los últimos 15 minutos`,
        { exact: true }
      )
    ).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
});

test('answers chosen before the JavaScript arrives are kept', async ({ page }) => {
  // Hold every script of the app. The page shows only its prerendered HTML until release().
  let release = () => {};
  const scriptsArrive = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/_app/**/*.js', async (route) => {
    await scriptsArrive;
    await route.continue();
  });

  await page.goto('/reportar', { waitUntil: 'domcontentloaded' });
  const origin = page.getByLabel('¿De qué banco sale el pago?');
  const destination = page.getByLabel('¿A qué banco llega el pago?');
  const type = page.getByLabel('La app da error');
  const send = page.getByRole('button', { name: 'Enviar reporte' });
  await origin.selectOption('Banesco');
  await destination.selectOption('Mercantil');
  await type.check();
  // The three answers are chosen, but the button is still off: the JavaScript has not run.
  await expect(send).toBeDisabled();

  release();

  // The button turns on only after hydration, and only when the three answers survive it.
  await expect(send).toBeEnabled();
  await expect(origin).toHaveValue('banesco');
  await expect(destination).toHaveValue('mercantil');
  await expect(type).toBeChecked();
});

test('the report button of an open pair arrives with both banks chosen', async ({ page }) => {
  await page.goto('/?banco=banesco');
  const panel = page.getByRole('region', { name: 'Tu banco' });
  await panel.getByRole('button', { name: /Banco Plaza/ }).click();
  await panel.getByRole('link', { name: 'Reportar este par' }).click();

  await expect(page).toHaveURL(/\/reportar\?de=plaza&a=banesco$/);
  await expect(page.getByLabel('¿De qué banco sale el pago?')).toHaveValue('plaza');
  await expect(page.getByLabel('¿A qué banco llega el pago?')).toHaveValue('banesco');
  // Only the problem is left: the focus waits on its first answer, and the page says so.
  await expect(page.getByLabel('El pago no sale')).toBeFocused();
  await expect(page.getByText('Falta elegir qué pasó.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar reporte' })).toBeDisabled();

  await page.getByLabel('Sale pero no llega').check();
  await expect(page.getByRole('button', { name: 'Enviar reporte' })).toBeEnabled();
});

test('the swap button changes origin and destination, and the thanks repeat the pair', async ({
  page
}) => {
  await page.goto('/reportar');
  await page.getByLabel('¿De qué banco sale el pago?').selectOption('Banesco');
  await page.getByLabel('¿A qué banco llega el pago?').selectOption('Mercantil');
  await page.getByRole('button', { name: 'Invertir origen y destino' }).click();

  await expect(page.getByLabel('¿De qué banco sale el pago?')).toHaveValue('mercantil');
  await expect(page.getByLabel('¿A qué banco llega el pago?')).toHaveValue('banesco');

  await page.getByLabel('La app da error').check();
  await page.getByRole('button', { name: 'Enviar reporte' }).click();
  await expect(page.getByRole('status')).toHaveText('Gracias, recibimos tu reporte.');
  await expect(page.getByText('Mercantil → Banesco · La app da error')).toBeVisible();

  // After "Enviar otro reporte" the form is empty again.
  await page.getByRole('button', { name: 'Enviar otro reporte' }).click();
  await expect(page.getByLabel('¿De qué banco sale el pago?')).toHaveValue('');
  await expect(page.getByText('Falta elegir el banco de origen.')).toBeVisible();
});
