import { expect, test } from '@playwright/test';

test('closing a day updates the active UF and archive in a second tab without a reload', async ({ context, page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Диализ', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить обмен', exact: true }).click();
  await page.getByLabel('Слито, мл', { exact: true }).fill('2175');
  await page.getByRole('button', { name: 'Добавить обмен', exact: true }).last().click();

  const secondTab = await context.newPage();
  const documentLoads: string[] = [];
  secondTab.on('domcontentloaded', () => documentLoads.push(secondTab.url()));
  await secondTab.goto('/');
  await secondTab.getByRole('button', { name: 'Диализ', exact: true }).click();
  const uf = secondTab.getByRole('heading', { name: 'Ультрафильтрация за текущий день' }).locator('..');
  await expect(uf).toContainText('+175');
  await expect(uf).toContainText('Всего обменов: 1');

  await page.getByRole('button', { name: 'Завершить день', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Завершить день', exact: true }).click();
  await expect(uf).toContainText('Всего обменов: 0');
  await expect(uf.getByText('0', { exact: true })).toBeVisible();
  await expect(secondTab.getByText('Обменов пока нет.')).toBeVisible();

  await secondTab.getByRole('button', { name: 'История', exact: true }).click();
  const archived = secondTab.getByRole('button', { name: /1 обменов.*УФ: \+175 мл/ });
  await expect(archived).toHaveCount(1);
  await archived.click();
  await expect(secondTab.getByText('2000↑ / 2175↓')).toBeVisible();
  expect(documentLoads).toHaveLength(1);
});

for (const key of ['phostrack_day_history', 'phostrack_exchanges', 'phostrack_vitals']) {
  test(`preserves corrupt ${key} and blocks PDF generation`, async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', error => pageErrors.push(error));
    await page.addInitScript(storageKey => localStorage.setItem(storageKey, '[null]'), key);
    await page.goto('/');
    await page.getByRole('button', { name: 'Диализ', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Изменения отключены' })).toBeVisible();
    await expect(page.getByLabel('Вес, кг', { exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Добавить обмен', exact: true })).toBeDisabled();

    await page.getByRole('button', { name: 'История', exact: true }).click();
    await page.getByRole('button', { name: /Скачать дневник в PDF/ }).click();
    await page.getByLabel('Заполнять пропуски по настройкам').check();
    await page.getByRole('button', { name: 'Подготовить предпросмотр' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Экспорт остановлен' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Скачать PDF', exact: true })).toHaveCount(0);
    expect(await page.evaluate(storageKey => localStorage.getItem(storageKey), key)).toBe('[null]');
    expect(pageErrors).toEqual([]);
  });
}

for (const method of ['getItem', 'setItem'] as const) {
  test(`renders when settings storage ${method} throws during startup`, async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', error => pageErrors.push(error));
    await page.addInitScript(storageMethod => {
      const storageOperation = Storage.prototype[storageMethod];
      Object.defineProperty(Storage.prototype, storageMethod, {
        configurable: true,
        value(this: Storage, key: string, ...args: string[]) {
          if (key === 'phostrack_metric_limits') throw new DOMException('Storage unavailable', 'SecurityError');
          return Reflect.apply(storageOperation, this, [key, ...args]);
        },
      });
    }, method);
    await page.goto('/');
    await expect(page.getByRole('alert').filter({ hasText: 'Не удалось прочитать или сохранить настройки' })).toBeVisible();
    await page.getByRole('button', { name: 'Диализ', exact: true }).click();
    await expect(page.getByLabel('Вес, кг', { exact: true })).toBeEnabled();
    expect(pageErrors).toEqual([]);
  });
}
