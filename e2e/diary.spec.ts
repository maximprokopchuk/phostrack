import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('records measurements, preserves facts in the editable diary, and downloads a real PDF', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByRole('button', { name: /Gemini Flash/ }).click();
  await page.getByRole('button', { name: 'Готово', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('phostrack_model_provider'))).toBe('gemini');
  await page.getByRole('button', { name: 'Диализ', exact: true }).click();
  await page.getByLabel('Вес, кг', { exact: true }).fill('72.3');
  await page.getByRole('button', { name: 'Сохранить измерение' }).click();
  await page.getByLabel('Систолическое давление', { exact: true }).fill('122');
  await page.getByLabel('Диастолическое давление', { exact: true }).fill('78');
  // The confirmation label may still be visible; the same button remains available.
  await page.getByRole('button', { name: /Сохранить измерение|Сохранено!/ }).click();
  await page.getByRole('button', { name: 'Добавить обмен', exact: true }).click();
  await page.getByLabel('Слито, мл', { exact: true }).fill('2100');
  await page.getByRole('button', { name: 'Добавить обмен', exact: true }).last().click();
  await page.reload();
  await page.getByRole('button', { name: 'История', exact: true }).click();
  await page.getByRole('button', { name: /Скачать дневник в PDF/ }).click();
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; });
  await page.getByLabel('Начало периода').fill(today);
  await page.getByLabel('Конец периода').fill(today);
  await page.getByLabel('Заполнить заданными средними').check();
  await page.getByLabel('Средняя УФ за обмен, мл').fill('150');
  await page.getByLabel('Верхнее АД, мм рт. ст.').fill('120');
  await page.getByLabel('Нижнее АД, мм рт. ст.').fill('80');
  await page.getByRole('button', { name: 'Подготовить предпросмотр' }).click();
  const recorded = page.getByRole('group', { name: /^Обмен / }).filter({ has: page.getByText('Запись', { exact: true }) });
  await expect(recorded).toHaveCount(1);
  await expect(recorded.getByLabel('УФ, мл', { exact: true })).toHaveValue('100');
  await recorded.getByLabel('Цвет раствора').fill('прозрачный');
  await page.getByLabel('Суточный диурез, мл').fill('400');
  const measurements = page.getByRole('group', { name: /^Измерение / });
  await expect(measurements.getByLabel('Вес, кг', { exact: true }).first()).toHaveValue('72.3');
  await measurements.getByLabel('Вес, кг', { exact: true }).first().fill('72.4');
  await page.screenshot({ path: testInfo.outputPath('diary-preview.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать PDF', exact: true }).click();
  const download = await downloadPromise;
  const file = testInfo.outputPath('diary.pdf');
  await download.saveAs(file);
  expect((await readFile(file)).subarray(0, 5).toString()).toBe('%PDF-');
  expect((await readFile(file)).byteLength).toBeGreaterThan(10000);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('phostrack_vitals')!));
  expect(stored).toHaveLength(2);
  expect(stored.find((v: { weight: number }) => v.weight > 0).weight).toBe(72.3);
  expect(errors).toEqual([]);
});

test('exports a whole month and keeps a stale preview from being downloaded', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'История', exact: true }).click();
  await page.getByRole('button', { name: /Скачать дневник в PDF/ }).click();
  await page.getByRole('button', { name: 'Прошлый месяц' }).click();
  await page.getByRole('button', { name: 'Подготовить предпросмотр' }).click();
  await expect(page.getByLabel('Экспорт дневника')).toContainText(/\d+ дней/);
  // Only an expanded date mounts its editor, even for long periods.
  expect(await page.locator('input').count()).toBeLessThan(80);
  await page.getByLabel('Обменов в день').fill('3');
  await expect(page.getByRole('button', { name: 'Скачать PDF', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: /Пересобрать предпросмотр/ }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать PDF', exact: true }).click();
  expect((await downloadPromise).suggestedFilename()).toMatch(/Дневник_.+\.pdf/);
});

test('closing a day archives all readings and exports each exchange once', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Диализ', exact: true }).click();
  await page.getByLabel('Вес, кг', { exact: true }).fill('71.2');
  await page.getByRole('button', { name: 'Сохранить измерение' }).click();
  await page.getByRole('button', { name: 'Добавить обмен', exact: true }).click();
  await page.getByLabel('Слито, мл', { exact: true }).fill('2000');
  await page.getByRole('button', { name: 'Добавить обмен', exact: true }).last().click();
  await page.getByRole('button', { name: 'Завершить день', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Завершить/ }).click();
  await page.getByRole('button', { name: 'История', exact: true }).click();
  const history = await page.evaluate(() => JSON.parse(localStorage.getItem('phostrack_day_history')!));
  expect(history).toHaveLength(1);
  expect(history[0].exchanges).toHaveLength(1);
  expect(history[0].vitalsHistory).toHaveLength(1);
  expect(history[0].totalUF).toBe(0);
  await page.getByRole('button', { name: /Скачать дневник в PDF/ }).click();
  await page.getByRole('button', { name: 'Подготовить предпросмотр' }).click();
  // Open the current date, which need not be the first day of this month.
  const todayLabel = await page.evaluate(() => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()).replace(' г.', ''));
  const dateButton = page.getByRole('button', { name: new RegExp(todayLabel) });
  if (await dateButton.getAttribute('aria-expanded') !== 'true') await dateButton.click();
  const recorded = page.getByRole('group', { name: /^Обмен / }).filter({ has: page.getByText('Запись', { exact: true }) });
  await expect(recorded).toHaveCount(1);
  await expect(recorded.getByLabel('УФ, мл', { exact: true })).toHaveValue('0');
});
