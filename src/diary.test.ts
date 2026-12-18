import { describe, expect, it } from 'vitest';
import { buildDiary, createDiarySettings, diaryCellText, validateDiarySettings } from './diary';
import type { DayRecord, DialysisExchange } from './types';

const now = new Date(2024, 1, 28, 12);
const settings = { ...createDiarySettings(now), startDate: '2024-02-28', pressureCount: 1, exchangeTimes: ['12:00'], averageUF: '50', fillMissing: true };
const exchange: DialysisExchange = { id: 'a', timestamp: +now, fillVolume: 1000, drainVolume: 950, uf: -50, solutionType: 'A' };
const vital = { id: 'b', date: '2024-02-28', systolic: 120, diastolic: 79, weight: 0, temperature: 0 };

describe('diary', () => {
  it('uses the entire local month and leaves future slots blank', () => {
    expect(createDiarySettings(now)).toMatchObject({ startDate: '2024-02-01', endDate: '2024-02-29', fillMissing: false, pressureCount: 2 });
    const [today, tomorrow] = buildDiary(settings, [], [], [], now);
    expect(diaryCellText(today.exchanges[0].uf)).toBe('50*');
    expect(diaryCellText(tomorrow.exchanges[0].time)).toBe('—');
  });

  it('keeps all real exchanges, preserves signed and zero UF, and resolves archived duplicates', () => {
    const archive = { exchanges: [exchange], vitals: vital } as DayRecord;
    const second = { ...exchange, id: 'other', timestamp: +now + 1000 };
    const [day] = buildDiary(settings, [archive], [{ ...exchange, uf: 0 }, second], [], now);
    expect(day.exchanges.map(row => diaryCellText(row.uf))).toEqual(['0', '-50']);
  });

  it('keeps dated legacy measurements and individual timed readings, filling only missing groups', () => {
    const timed = { ...vital, id: 'timed', date: '2024-02-27', timestamp: +now, weight: 76 };
    const archive = { exchanges: [], vitals: vital, vitalsHistory: [timed] } as unknown as DayRecord;
    const [day] = buildDiary({ ...settings, weight: '75', weightCount: 2, temperature: '36.7' }, [archive], [], [timed], now);
    expect(day.measurements.map(row => [diaryCellText(row.time), diaryCellText(row.weight), diaryCellText(row.temperature)])).toEqual([
      ['—', '—', '—'], ['12:00', '76', '—'], ['—', '75*', '36.7*'],
    ]);
    expect(diaryCellText({ value: '12', source: 'manual' })).toBe('12†');
  });

  it('validates actual calendar days, inclusive range and counts', () => {
    expect(validateDiarySettings({ ...settings, startDate: '2024-02-30' })).toBeTruthy();
    expect(validateDiarySettings({ ...settings, startDate: '2024-01-01', endDate: '2024-12-31' })).toBeNull();
    expect(validateDiarySettings({ ...settings, startDate: '2024-01-01', endDate: '2025-01-01' })).toBeTruthy();
    expect(validateDiarySettings({ ...settings, pressureCount: 0 })).toBeTruthy();
  });
});

describe('archive precedence and matching', () => {
  it('prefers the newest archive and then the current record by ID', () => {
    const old = { exchanges: [exchange], vitals: vital } as DayRecord;
    const updated = { exchanges: [{ ...exchange, uf: -7 }], vitals: { ...vital, weight: 80 } } as DayRecord;
    const archived = buildDiary(settings, [updated, old], [], [], now)[0];
    expect(archived.exchanges.map(row => row.uf)).toEqual([{ value: '-7', source: 'recorded' }]);
    expect(archived.measurements.map(row => row.weight.value)).toEqual(['80']);
    const current = buildDiary(settings, [updated, old], [{ ...exchange, uf: 0 }], [{ ...vital, id: 'legacy-update', weight: 81 }], now)[0];
    expect(current.exchanges.map(row => row.uf)).toEqual([{ value: '0', source: 'recorded' }]);
    expect(current.measurements.map(row => row.weight.value)).toEqual(['81']);
  });

  it('assigns archive exchanges by event time across a calendar midnight', () => {
    const midnight = new Date(2024, 1, 29);
    const archive = { dayStart: +now, dayEnd: +midnight + 100, exchanges: [
      { ...exchange, timestamp: +midnight - 1 }, { ...exchange, id: 'after', timestamp: +midnight },
    ] } as DayRecord;
    const days = buildDiary(settings, [archive], [], [], midnight);
    expect(days.map(day => day.exchanges.map(row => row.time.value))).toEqual([['23:59'], ['00:00']]);
  });

  it('counts missing readings independently and preserves actual readings above the configured count', () => {
    const timed = Array.from({ length: 3 }, (_, i) => ({
      ...vital, id: String(i), timestamp: +now + i * 60000,
      systolic: i ? 0 : 121, diastolic: i ? 0 : 77, weight: i === 1 ? 80 : 0, temperature: 36.3 + i,
    }));
    const [day] = buildDiary({ ...settings, systolic: '119', diastolic: '73', pressureCount: 2,
      weightCount: 4, weight: '79', temperatureCount: 1, temperature: '37' }, [], [], timed.reverse(), now);
    const values = (field: 'time' | 'systolic' | 'diastolic' | 'weight' | 'temperature') =>
      day.measurements.map(row => diaryCellText(row[field]));
    expect(values('time')).toEqual(['12:00', '12:01', '12:02', '—', '—', '—']);
    expect(values('systolic')).toEqual(['121', '—', '—', '119*', '—', '—']);
    expect(values('diastolic')).toEqual(['77', '—', '—', '73*', '—', '—']);
    expect(values('weight')).toEqual(['—', '80', '—', '79*', '79*', '79*']);
    expect(values('temperature')).toEqual(['36.3', '37.3', '38.3', '—', '—', '—']);
  });

  it('leaves every future-day template cell empty with averages enabled', () => {
    const [, future] = buildDiary({ ...settings, weight: '80', temperature: '36.7', systolic: '120', diastolic: '80',
      solutionType: 'A', fillVolume: '2000' }, [], [], [], now);
    for (const row of [...future.exchanges, ...future.measurements]) {
      for (const [key, value] of Object.entries(row)) if (key !== 'id') expect(value).toEqual({ value: '', source: 'empty' });
    }
  });

  it.each([
    { startDate: '' }, { endDate: '2023-02-29' }, { endDate: '2024-02-27' },
    { exchangeTimes: [] }, { exchangeTimes: Array(13).fill('08:00') }, { exchangeTimes: ['24:00'] },
    { pressureCount: Infinity }, { weightCount: 1.5 }, { temperatureCount: 9 },
    { averageUF: 'NaN' }, { weight: 'abc' }, { fillVolume: '-1' },
  ])('rejects invalid settings %j before building rows', invalid => {
    const input = { ...settings, ...invalid };
    expect(validateDiarySettings(input)).toBeTruthy();
    expect(() => buildDiary(input, [], [], [], now)).toThrow(RangeError);
  });
});

describe('template safeguards', () => {
  it.each([
    { exchangeTimes: ['12:00', '12:00'] }, { systolic: '120' }, { diastolic: '80' },
    { systolic: '90', diastolic: '90' }, { systolic: '120.5', diastolic: '80' },
    { systolic: '251', diastolic: '80' }, { systolic: '120', diastolic: '39' },
    { weight: '19.9' }, { temperature: '42.1' },
  ])('rejects invalid averages %j only when filling', values => {
    expect(validateDiarySettings({ ...settings, ...values })).toBeTruthy();
    expect(validateDiarySettings({ ...settings, ...values, fillMissing: false })).toBeNull();
  });

  it('accepts cleared hidden time settings but still enforces the exchange count', () => {
    expect(validateDiarySettings({ ...settings, fillMissing: false, exchangeTimes: [''] })).toBeNull();
    expect(validateDiarySettings({ ...settings, fillMissing: false, exchangeTimes: [] })).toBeTruthy();
  });

  it('normalizes decimal averages and leaves color and diuresis blank', () => {
    const [day] = buildDiary({ ...settings, averageUF: '-2,5', temperature: '36,6' }, [], [], [], now);
    expect(day.exchanges[0].uf.value).toBe('-2.5');
    expect(day.measurements[0].temperature.value).toBe('36.6');
    expect(day.diuresis).toEqual({ value: '', source: 'empty' });
    expect(day.exchanges[0].color).toEqual({ value: '', source: 'empty' });
  });
});

it('keeps template pressure separate from the timestamp of a real weight reading', () => {
  const timestamp = +new Date(2024, 1, 28, 18, 24);
  const reading = { ...vital, weight: 75, systolic: 0, diastolic: 0, timestamp };
  const [day] = buildDiary({ ...settings, systolic: '119', diastolic: '81' }, [], [], [reading], now);
  expect(day.measurements.map(row => [row.time, row.weight, row.systolic, row.diastolic].map(diaryCellText))).toEqual([
    ['18:24', '75', '—', '—'], ['—', '—', '119*', '81*'],
  ]);
});

it('does not mutate source history or active data when generating and editing the output', () => {
  const archive = { exchanges: [exchange], vitals: vital, vitalsHistory: [vital] } as DayRecord;
  const input = { settings: structuredClone(settings), history: [archive], exchanges: [exchange], vitals: [vital] };
  const before = structuredClone(input);
  const [day] = buildDiary(input.settings, input.history, input.exchanges, input.vitals, now);
  day.exchanges[0].uf.value = '999';
  day.measurements[0].systolic.value = '111';
  expect(input).toEqual(before);
});
