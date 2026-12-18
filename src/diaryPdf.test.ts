import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDiary, createDiarySettings, type DiaryCell } from './diary';
import { createDiaryPdf, diaryTableRows, validateDiaryDraft } from './diaryPdf';

const now = new Date(2026, 11, 18, 12);
const settings = { ...createDiarySettings(now), startDate: '2026-12-18', endDate: '2026-12-18', fillMissing: true, averageUF: '100' };
const manual = (value: string): DiaryCell => ({ value, source: 'manual' });

describe('PDF diary', () => {
  it('prints edited values plainly and marks estimated UF in the daily subtotal', () => {
    const days = buildDiary(settings, [], [{ id: 'real', timestamp: +now, fillVolume: 2000, drainVolume: 1950, uf: -50, solutionType: '1.5%' }], [], now);
    days[0].exchanges[0].color = manual('прозрачный');
    days[0].measurements[0].weight = manual('72.4');
    days[0].diuresis = manual('0');
    const table = diaryTableRows(days);
    expect(table.flat()).toContain('прозрачный');
    expect(table.flat()).toContain('72.4');
    expect(table.at(-1)).toEqual([
      { content: 'За сутки', colSpan: 3 },
      { content: 'УФ, мл: 250*', colSpan: 5 },
      { content: 'Диурез, мл: 0', colSpan: 3 },
    ]);
    expect(JSON.stringify(table)).not.toMatch(/†|Средние|Правки/);
    expect(table.slice(0, -1).every(row => row[0] === '18.12.2026')).toBe(true);
  });

  it('labels the first row of a planned day and prints measurements without their time', () => {
    const [day] = buildDiary(settings, [], [], [], now);
    day.measurements[0].time = manual('14:37');
    day.measurements[0].systolic = manual('130');
    day.measurements[0].diastolic = manual('80');
    const rows = diaryTableRows([{ ...day, date: '2026-12-31', planned: true }]);
    expect(rows[0][0]).toBe('31.12.2026\nплан');
    expect(rows[1][0]).toBe('31.12.2026');
    expect(rows[0]).toHaveLength(11);
    expect(rows[0]).toContain('130/80');
    expect(rows.flat()).not.toContain('14:37');
  });

  it('keeps the estimate mark on edited estimates and their daily UF total', () => {
    const [day] = buildDiary(settings, [], [], [], now);
    day.exchanges = [day.exchanges[0]];
    day.exchanges[0].uf = { value: '81', source: 'manual', estimated: true };
    day.exchanges[0].color = manual('светлый');
    const rows = diaryTableRows([day]);
    expect(rows.flat()).toContain('81*');
    expect(rows.flat()).toContain('светлый');
    expect(rows.at(-1)).toContainEqual({ content: 'УФ, мл: 81*', colSpan: 5 });
    expect(JSON.stringify(rows)).not.toContain('†');
  });

  it('preserves partial legacy blood pressure and validates manual edits', () => {
    const days = buildDiary(settings, [], [], [{ id: 'legacy', date: '2026-12-18', systolic: 120, diastolic: 0, weight: 0, temperature: 0 }], now);
    expect(validateDiaryDraft(days)).toBeNull();
    expect(diaryTableRows(days).flat()).toContain('120/—');
    days[0].measurements[0].systolic = manual('130');
    expect(validateDiaryDraft(days)).toContain('оба значения');
    days[0].measurements[0].diastolic = manual('140');
    expect(validateDiaryDraft(days)).toContain('выше');
    days[0].measurements[0].diastolic = manual('80');
    days[0].diuresis = manual('-1');
    expect(validateDiaryDraft(days)).toContain('диурез');
  });

  it('creates a multi-page PDF with an embedded Cyrillic font', () => {
    const days = buildDiary({ ...settings, startDate: '2026-12-01', endDate: '2026-12-31' }, [], [], [], now);
    const font = readFileSync('public/fonts/DejaVuSans.ttf').toString('base64');
    const doc = createDiaryPdf(days, 'Тестовый пациент', font, { address: 'Тестовый адрес', birthDate: '2000' });
    const pdf = doc.output();
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(pdf).toContain('/ToUnicode');
    expect(pdf).toContain('/FontFile2');
    // jsPDF stores the embedded font's glyph IDs in each page's text operators.
    const fontData = doc.getFont().metadata as unknown as { characterToGlyph(code: number): number };
    const encoded = (text: string) => Array.from(text, ch => fontData.characterToGlyph(ch.charCodeAt(0)).toString(16).padStart(4, '0')).join('');
    const pages = (doc.internal.pages as unknown as string[][]).slice(1).map(operators => operators.join('\n'));
    for (const [index, page] of pages.entries()) {
      expect(page.includes(encoded('Полис ОМС'))).toBe(index === 0);
      expect(page).toContain(encoded('Период:'));
      expect(page).not.toContain(encoded('Замер'));
      expect(page).toContain(encoded('NephroLog · ' + (index + 1)));
      expect(page).toContain(encoded('За сутки'));
    }
    for (let day = 1; day <= 31; day++) {
      // The period in the page banner also contains the first and last dates.
      if (day === 1 || day === 31) continue;
      const date = String(day).padStart(2, '0') + '.12.2026';
      expect(pages.filter(page => page.includes(encoded(date)))).toHaveLength(1);
    }
  });
  it('keeps the subtotal with readings when a single day spans several pages', () => {
    const days = buildDiary(settings, [], [], [], now);
    const exchange = days[0].exchanges[0];
    days[0].exchanges = Array.from({ length: 60 }, (_, i) => ({ ...exchange, id: String(i) }));
    const doc = createDiaryPdf(days, '', readFileSync('public/fonts/DejaVuSans.ttf').toString('base64'));
    const pages = (doc.internal.pages as unknown as string[][]).slice(1).map(operators => operators.join('\n'));
    const font = doc.getFont().metadata as unknown as { characterToGlyph(code: number): number };
    const encode = (s: string) => Array.from(s, c => font.characterToGlyph(c.charCodeAt(0)).toString(16).padStart(4, '0')).join('');
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.at(-1)).toContain('<' + encode('60') + '> Tj');
    expect(pages.at(-1)).toContain('<' + encode('За сутки') + '> Tj');
  });

});
