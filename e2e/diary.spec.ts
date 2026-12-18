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
  await page.getByLabel('Заполнять пропуски по настройкам').check();
  await page.getByLabel('УФ за обмен по умолчанию, мл').fill('150');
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

test('exports a whole month and keeps a stale preview from being downloaded', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date(2026, 11, 18, 12));
  await page.goto('/');
  await page.getByRole('button', { name: 'История', exact: true }).click();
  await page.getByRole('button', { name: /Скачать дневник в PDF/ }).click();
  await page.getByRole('button', { name: 'Текущий месяц' }).click();
  await page.getByLabel('Заполнять пропуски по настройкам').check();
  await page.getByLabel('Варьировать заполнение в заданных пределах').check();
  const ranges = [[80, 160], [130, 230], [150, 250], [90, 180]];
  for (const [index, [min, max]] of ranges.entries()) {
    await page.getByLabel(`УФ обмена ${index + 1}: от, мл`).fill(String(min));
    await page.getByLabel(`УФ обмена ${index + 1}: до, мл`).fill(String(max));
  }
  await page.getByLabel('Объём заливки, мл').fill('2000');
  await page.getByLabel('Верхнее АД: от, мм рт. ст.').fill('100');
  await page.getByLabel('Верхнее АД: до, мм рт. ст.').fill('145');
  await page.getByLabel('Нижнее АД: от, мм рт. ст.').fill('60');
  await page.getByLabel('Нижнее АД: до, мм рт. ст.').fill('90');
  await page.getByLabel('Сдвиг времени, ±мин').fill('15');
  await page.getByLabel('Вес в начале периода, кг').fill('72');
  await page.getByLabel('Вес в конце периода, кг').fill('70');
  await page.getByLabel('Колебания веса, ±кг').fill('0.4');
  await page.getByLabel('Температура: от, °C').fill('36.3');
  await page.getByLabel('Температура: до, °C').fill('36.8');
  await page.screenshot({ path: testInfo.outputPath('distribution-settings.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Подготовить предпросмотр' }).click();
  await expect(page.getByLabel('Экспорт дневника')).toContainText(/\d+ дней/);
  // Only an expanded date mounts its editor, even for long periods.
  expect(await page.locator('input').count()).toBeLessThan(80);
  await page.getByLabel('Сдвиг времени, ±мин').fill('10');
  await expect(page.getByRole('button', { name: 'Скачать PDF', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: /Пересобрать предпросмотр/ }).click();
  const dateButtons = page.locator('button[aria-expanded]');
  if (await dateButtons.first().getAttribute('aria-expanded') !== 'true') await dateButtons.first().click();
  const exchanges = page.getByRole('group', { name: /^Обмен / });
  await expect(exchanges).toHaveCount(4);
  for (const [index, [min, max]] of ranges.entries()) {
    const row = exchanges.nth(index);
    const uf = Number(await row.getByLabel('УФ, мл', { exact: true }).inputValue());
    expect(uf).toBeGreaterThanOrEqual(min);
    expect(uf).toBeLessThanOrEqual(max);
    expect(Number(await row.getByLabel('Слито, мл', { exact: true }).inputValue())).toBe(2000 + uf);
  }
  const firstMeasurement = page.getByRole('group', { name: /^Измерение / }).first();
  const systolic = Number(await firstMeasurement.getByLabel('Верхнее АД', { exact: true }).inputValue());
  const diastolic = Number(await firstMeasurement.getByLabel('Нижнее АД', { exact: true }).inputValue());
  expect(systolic % 10).toBe(0);
  expect(diastolic % 10).toBe(0);
  expect(systolic).toBeGreaterThanOrEqual(100);
  expect(systolic).toBeLessThanOrEqual(145);
  expect(diastolic).toBeGreaterThanOrEqual(60);
  expect(diastolic).toBeLessThanOrEqual(90);
  expect(Number(await firstMeasurement.getByLabel('Вес, кг', { exact: true }).inputValue())).toBe(72);
  await dateButtons.first().click();
  await dateButtons.last().click();
  await expect(dateButtons).toHaveCount(31);
  await expect(dateButtons.last()).toContainText('31 декабря 2026');
  await expect(dateButtons.last()).toContainText('расчётный план');
  await expect(page.getByRole('group', { name: /^Обмен / })).toHaveCount(4);
  for (const row of await page.getByRole('group', { name: /^Обмен / }).all()) {
    expect(await row.getByLabel('УФ, мл', { exact: true }).inputValue()).not.toBe('');
  }
  expect(Number(await page.getByRole('group', { name: /^Измерение / }).first().getByLabel('Вес, кг', { exact: true }).inputValue())).toBe(70);
  await page.screenshot({ path: testInfo.outputPath('distribution-preview.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать PDF', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/Дневник_.+\.pdf/);
  await download.saveAs(testInfo.outputPath('varied-month.pdf'));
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
