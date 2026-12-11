import { expect, test } from '@playwright/test';

test('the status screen shows the 10 × 10 matrix of bank pairs', async ({ page }) => {
  await page.goto('/');

  // The migration seeds 10 banks, and every bank pairs with every bank: 10 × 10.
  const matrix = page.getByRole('table', { name: 'Todos los pares' });
  await expect(matrix.getByRole('rowheader')).toHaveCount(10);
  await expect(matrix.getByRole('columnheader')).toHaveCount(11);
  await expect(matrix.getByRole('cell')).toHaveCount(100);
  // The diagonal stays empty: a bank does not pay itself through the clearing house.
  await expect(matrix.getByText('Mismo banco')).toHaveCount(10);
  await expect(matrix.getByText(/^Banco de Venezuela → Banesco: \d+ reportes?, /)).toHaveCount(1);
  await expect(matrix.getByText(/^Banco Plaza → Bancamiga: \d+ reportes?, /)).toHaveCount(1);
});

test('a chosen bank shows its entrada and salida and stays in the URL', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Tu banco' });

  await panel.getByRole('button', { name: 'Elige un banco' }).click();
  const sheet = page.getByRole('dialog', { name: 'Elige un banco' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('link', { name: 'Mercantil' }).click();

  await expect(page).toHaveURL(/\/\?banco=mercantil$/);
  await expect(sheet).toBeHidden();
  await expect(panel.getByRole('heading', { level: 3, name: 'Mercantil' })).toBeVisible();
  // The nine other banks of the entrada: one is the open pair, the other eight are rows.
  await expect(panel.getByRole('listitem')).toHaveCount(9);
  await expect(panel.getByRole('heading', { level: 4 })).toContainText('→ Mercantil');
  // The status stays on screen while the bank changes: no loading state.
  await expect(page.getByText('Cargando estado…')).toHaveCount(0);

  await panel.getByText('Salida', { exact: true }).click();
  await expect(panel.getByText('Pagos que salen de Mercantil')).toBeVisible();
  await expect(panel.getByRole('listitem')).toHaveCount(9);
  await expect(panel.getByRole('heading', { level: 4 })).toContainText('Mercantil →');

  // A reload, or the same link on another phone, shows the same bank.
  await page.reload();
  await expect(panel.getByRole('heading', { level: 3, name: 'Mercantil' })).toBeVisible();

  // A tap on a row of the matrix chooses that bank.
  await page.getByRole('rowheader', { name: 'Banesco' }).getByRole('link').click();
  await expect(page).toHaveURL(/\/\?banco=banesco#tu-banco$/);
  await expect(panel.getByRole('heading', { level: 3, name: 'Banesco' })).toBeVisible();
});

test('an unknown bank in the URL asks to choose a bank', async ({ page }) => {
  await page.goto('/?banco=nope');

  await expect(page.getByText('Elige tu banco')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Todos los pares' })).toBeVisible();
});

test('the bank is remembered on this device, and a link with a bank always wins', async ({
  page
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Elige un banco' }).click();
  await page
    .getByRole('dialog', { name: 'Elige un banco' })
    .getByRole('link', { name: 'Bancaribe' })
    .click();
  await expect(page).toHaveURL(/\/\?banco=bancaribe$/);

  // The next visit has no ?banco=, so it opens on the remembered bank and puts it in the URL.
  await page.goto('/');
  await expect(page).toHaveURL(/\/\?banco=bancaribe$/);
  const panel = page.getByRole('region', { name: 'Tu banco' });
  await expect(panel.getByRole('heading', { level: 3, name: 'Bancaribe' })).toBeVisible();

  // A shared link shows its own bank, and does not replace the remembered one.
  await page.goto('/?banco=exterior');
  await expect(panel.getByRole('heading', { level: 3, name: 'Banco Exterior' })).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/\?banco=bancaribe$/);
});

test('a bank of the list opens as a pair that can be reported or shown to the customer', async ({
  page
}) => {
  await page.goto('/?banco=banesco');
  const panel = page.getByRole('region', { name: 'Tu banco' });

  // Any pair of the entrada: tap its row and it opens in place, with its sentence.
  await panel.getByRole('button', { name: /Banco Plaza/ }).click();
  const pair = panel.getByRole('group', { name: 'Pago de Banco Plaza a Banesco' });
  await expect(pair).toBeVisible();
  await expect(pair).toBeFocused();
  await expect(pair.getByRole('heading', { level: 4 })).toHaveText('Banco Plaza → Banesco');

  // The sheet for the customer says the same sentence in big letters. Escape closes it.
  await pair.getByRole('button', { name: 'Mostrar al cliente' }).click();
  const show = page.getByRole('dialog', { name: 'Banco Plaza → Banesco' });
  await expect(show).toBeVisible();
  await expect(show.getByText(/ en los últimos 15 minutos$/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(show).toBeHidden();
  await expect(pair.getByRole('button', { name: 'Mostrar al cliente' })).toBeFocused();
});

// The narrowest phone: the ten columns of the matrix and the row of the bank must not push the page.
for (const path of ['/?banco=banesco', '/', '/reportar']) {
  test(`no horizontal scroll at 320 px on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
  });
}
