import { expect, test, type Page } from '@playwright/test';

test('keeps keyboard focus in dialogs and restores it after Escape', async ({ page }) => {
  await page.goto('/');
  for (const [openerName, dialogName] of [
    ['Настройки', 'Настройки'],
    ['Рекомендации по питанию', 'Рекомендации по питанию'],
    ['Добавить обмен', 'Новый обмен'],
  ]) {
    if (openerName === 'Добавить обмен') await page.getByRole('button', { name: 'Диализ', exact: true }).click();
    const opener = page.getByRole('button', { name: openerName, exact: true });
    await opener.focus();
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: dialogName, exact: true });
    await expect(dialog).toBeVisible();
    const controls = dialog.locator('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]');
    await expect(controls.first()).toBeFocused();
    await controls.last().focus();
    await page.keyboard.press('Tab');
    await expect(controls.first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(controls.last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  }
});

async function waitForServiceWorker(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>(resolve => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
    });
  });
}

test('opens the app offline after the first visit and service worker activation', async ({ context, page }) => {
  await page.goto('/');
  const dialysis = page.getByRole('button', { name: 'Диализ', exact: true });
  await expect(dialysis).toBeVisible();
  await waitForServiceWorker(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await dialysis.click();
  await page.getByLabel('Вес, кг', { exact: true }).fill('72.3');
  await page.getByRole('button', { name: 'Сохранить измерение' }).click();
  await page.reload();
  await dialysis.click();
  await expect(page.getByText(/Вес 72[.,]3 кг/)).toBeVisible();
});

test('downloads a PDF offline after generating one online', async ({ context, page }) => {
  await page.goto('/');
  await waitForServiceWorker(page);
  const generate = async () => {
    await page.getByRole('button', { name: 'История', exact: true }).click();
    await page.getByRole('button', { name: /Скачать дневник в PDF/ }).click();
    await page.getByLabel('Начало периода').fill('2026-12-18');
    await page.getByLabel('Конец периода').fill('2026-12-18');
    await page.getByRole('button', { name: 'Подготовить предпросмотр' }).click();
    const downloadReady = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Скачать PDF', exact: true }).click();
    const download = await downloadReady;
    expect(download.suggestedFilename()).toBe('Дневник_2026-12-18_2026-12-18.pdf');
    expect(await download.failure()).toBeNull();
  };

  await generate();
  await context.setOffline(true);
  await page.reload();
  await generate();
});
