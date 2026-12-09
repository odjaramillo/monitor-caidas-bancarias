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
  const bank = page.getByLabel('Banco', { exact: true });

  await bank.selectOption('Mercantil');

  await expect(page).toHaveURL(/\/\?banco=mercantil$/);
  const entrada = page.getByRole('region', { name: /^Entrada/ });
  const salida = page.getByRole('region', { name: /^Salida/ });
  await expect(entrada.getByRole('listitem')).toHaveCount(9);
  await expect(salida.getByRole('listitem')).toHaveCount(9);
  await expect(entrada.getByRole('listitem').first()).toContainText('→ Mercantil');
  await expect(salida.getByRole('listitem').first()).toContainText('Mercantil →');
  // The status stays on screen while the bank changes: no loading state.
  await expect(page.getByText('Cargando estado…')).toHaveCount(0);

  // A reload, or the same link on another phone, shows the same bank.
  await page.reload();
  await expect(bank).toHaveValue('mercantil');

  // A tap on a row of the matrix chooses that bank.
  await page.getByRole('rowheader', { name: 'Banesco' }).getByRole('link').click();
  await expect(page).toHaveURL(/\/\?banco=banesco#tu-banco$/);
  await expect(bank).toHaveValue('banesco');
});

test('an unknown bank in the URL asks to choose a bank', async ({ page }) => {
  await page.goto('/?banco=nope');

  await expect(page.getByText('Elige tu banco')).toBeVisible();
  await expect(page.getByLabel('Banco', { exact: true })).toHaveValue('');
  await expect(page.getByRole('table', { name: 'Todos los pares' })).toBeVisible();
});
