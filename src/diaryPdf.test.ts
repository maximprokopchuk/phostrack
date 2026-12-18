import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDiary, createDiarySettings, type DiaryCell } from './diary';
import { createDiaryPdf, diaryTableRows, validateDiaryDraft } from './diaryPdf';

const now = new Date(2026, 11, 18, 12);
const settings = { ...createDiarySettings(now), startDate: '2026-12-18', endDate: '2026-12-18', fillMissing: true, averageUF: '100' };
const manual = (value: string): DiaryCell => ({ value, source: 'manual' });

describe('PDF diary', () => {
  it('uses the edited values and provenance in the table, and separates daily UF sources', () => {
    const days = buildDiary(settings, [], [{ id: 'real', timestamp: +now, fillVolume: 2000, drainVolume: 1950, uf: -50, solutionType: '1.5%' }], [], now);
    days[0].exchanges[0].color = manual('прозрачный');
    days[0].measurements[0].weight = manual('72.4');
    days[0].diuresis = manual('0');
    const table = diaryTableRows(days);
    expect(table.flat()).toContain('прозрачный†');
    expect(table.flat()).toContain('72.4†');
    expect(table.flat()).toContain('0†');
    expect(table.at(-1)).toContain('Записи: -50');
    expect(table.at(-1)).toContain('Средние*: 300');
    expect(table.at(-1)).toContain('250*');
    expect(table.every(row => row[0] === '18.12.2026')).toBe(true);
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
  });
});
