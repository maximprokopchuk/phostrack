import { describe, expect, it } from 'vitest';
import { buildDiary, createDiaryDistribution, createDiarySettings, diaryCellText, validateDiarySettings } from './diary';
import type { DayRecord, DialysisExchange } from './types';

const now = new Date(2024, 1, 28, 12);
const settings = { ...createDiarySettings(now), startDate: '2024-02-28', pressureCount: 1, exchangeTimes: ['12:00'], averageUF: '50', fillMissing: true };
const exchange: DialysisExchange = { id: 'a', timestamp: +now, fillVolume: 1000, drainVolume: 950, uf: -50, solutionType: 'A' };
const vital = { id: 'b', date: '2024-02-28', systolic: 120, diastolic: 79, weight: 0, temperature: 0 };

describe('diary', () => {
  it('uses the entire local month and fills future slots as a plan', () => {
    expect(createDiarySettings(now)).toMatchObject({ startDate: '2024-02-01', endDate: '2024-02-29', fillMissing: false, pressureCount: 2 });
    const [today, tomorrow] = buildDiary(settings, [], [], [], now);
    expect(diaryCellText(today.exchanges[0].uf)).toBe('50*');
    expect(diaryCellText(tomorrow.exchanges[0].time)).toBe('12:00*');
    expect(today.planned).toBeUndefined();
    expect(tomorrow.planned).toBe(true);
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
    expect(values('systolic')).toEqual(['121', '—', '—', '120*', '—', '—']);
    expect(values('diastolic')).toEqual(['77', '—', '—', '70*', '—', '—']);
    expect(values('weight')).toEqual(['—', '80', '—', '79*', '79*', '79*']);
    expect(values('temperature')).toEqual(['36.3', '37.3', '38.3', '—', '—', '—']);
  });

  it('fills configured future-day values when filling is enabled', () => {
    const [, future] = buildDiary({ ...settings, weight: '80', temperature: '36.7', systolic: '120', diastolic: '80',
      solutionType: 'A', fillVolume: '2000' }, [], [], [], now);
    expect(future.planned).toBe(true);
    expect(future.exchanges[0]).toMatchObject({ time: { value: '12:00', source: 'average' }, uf: { value: '50', source: 'average' }, drainVolume: { value: '2050', source: 'average' } });
    expect(future.measurements[0]).toMatchObject({ systolic: { value: '120', source: 'average' }, diastolic: { value: '80', source: 'average' }, weight: { value: '80', source: 'average' }, temperature: { value: '36.7', source: 'average' } });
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
    ['18:24', '75', '—', '—'], ['—', '—', '120*', '80*'],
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

describe('generated distributions', () => {
  const endOfMonth = new Date(2024, 1, 29, 12);
  const variable = {
    ...createDiarySettings(endOfMonth), fillMissing: true, exchangeTimes: ['00:00', '12:00', '23:59'],
    averageUF: '50', fillVolume: '2000', weight: '80',
    distribution: {
      ...createDiaryDistribution(3), enabled: true, timeJitterMinutes: 20,
      ufRanges: [{ min: '-120', max: '-20' }, { min: '150', max: '450' }, { min: '', max: '' }],
      systolicMin: '110', systolicMax: '140', diastolicMin: '70', diastolicMax: '100',
      weightEnd: '77,25', weightFluctuation: '0,5', temperatureMin: '36,2', temperatureMax: '37,1',
    },
  };
  const makeDiary = (input = variable) => buildDiary(input, [], [], [], endOfMonth);
  const ranges = [[-120, -20], [150, 450], [50, 50]];

  it('varies estimates over a full month within each slot range and derives drain from fill and UF', () => {
    const days = makeDiary();
    expect(days).toHaveLength(29);
    for (const [slot, [min, max]] of ranges.entries()) {
      const rows = days.map(day => day.exchanges.find(row => row.id.endsWith('-' + slot))!);
      const uf = rows.map(row => Number(row.uf.value));
      for (const [i, row] of rows.entries()) {
        expect(uf[i]).toBeGreaterThanOrEqual(min);
        expect(uf[i]).toBeLessThanOrEqual(max);
        expect(uf[i] % 10 || 0).toBe(0);
        expect(Number(row.drainVolume.value)).toBe(2000 + uf[i]);
        expect(row.drainVolume.source).toBe('average');
      }
      expect(new Set(uf).size).toBeGreaterThan(slot === 2 ? 0 : 1);
    }
    for (const day of days) {
      expect(day.exchanges[0].time.value).toMatch(/^00:(0\d|1\d|20)$/);
      expect(day.exchanges[2].time.value).toMatch(/^23:(39|[45]\d)$/);
      for (const reading of day.measurements) {
        expect(Number(reading.systolic.value) - Number(reading.diastolic.value)).toBe(40);
      }
      const temperature = Number(day.measurements[0].temperature.value);
      expect(temperature).toBeGreaterThanOrEqual(36.2);
      expect(temperature).toBeLessThanOrEqual(37.1);
    }
  });

  it('repeats a seed, rerolls estimates, and keeps other fields stable if records use generated slots', () => {
    const expected = makeDiary();
    expect(makeDiary()).toEqual(expected);
    expect(makeDiary({ ...variable, distribution: { ...variable.distribution, seed: 9 } })).not.toEqual(expected);
    const recorded = { ...exchange, timestamp: +endOfMonth };
    const withRecord = buildDiary(variable, [], [recorded], [], endOfMonth);
    const last = withRecord.at(-1)!;
    expect(last.exchanges.find(row => row.id === exchange.id)?.uf).toEqual({ value: '-50', source: 'recorded' });
    expect(last.exchanges.filter(row => row.id !== exchange.id)).toEqual(expected.at(-1)!.exchanges.filter(row => !row.id.endsWith('-1')));
    expect(last.measurements).toEqual(expected.at(-1)!.measurements);
  });

  it.each(['77,25', '82,75'])('preserves weight endpoints and bounds variation around the trend to %s', weightEnd => {
    const days = makeDiary({ ...variable, distribution: { ...variable.distribution, weightEnd } });
    const weights = days.map(day => Number(day.measurements[0].weight.value));
    const end = Number(weightEnd.replace(',', '.'));
    expect(weights[0]).toBe(80);
    expect(weights.at(-1)).toBe(end);
    for (const [i, weight] of weights.entries()) {
      const target = 80 + (end - 80) * i / 28;
      expect(Math.abs(weight - target)).toBeLessThanOrEqual(0.55);
    }
    const withoutNoise = makeDiary({ ...variable, distribution: { ...variable.distribution, weightEnd, weightFluctuation: '' } });
    expect(days.map(day => day.measurements[0].weight)).not.toEqual(withoutNoise.map(day => day.measurements[0].weight));
  });

  it('rounds intermediate weights to tenths even when a tiny fluctuation contains no tenth', () => {
    const input = {
      ...variable, startDate: '2024-02-26', weight: '88.9',
      distribution: { ...variable.distribution, weightEnd: '89.0', weightFluctuation: '0.01' },
    };
    const weights = makeDiary(input).map(day => day.measurements[0].weight.value);
    expect(weights).toEqual(['88.9', '88.9', '89', '89.0']);
  });

  it('rejects a variable UF range without a step-aligned value and allows a fixed value', () => {
    const distribution = { ...variable.distribution, ufRanges: [{ min: '125', max: '127' }] };
    expect(validateDiarySettings({ ...variable, distribution })).toMatch(/нет значения с выбранным округлением/);
    const fixed = { ...distribution, ufRanges: [{ min: '125', max: '125' }] };
    const days = makeDiary({ ...variable, distribution: fixed });
    expect(days.every(day => day.exchanges.find(row => row.id.endsWith('-0'))?.uf.value === '125')).toBe(true);
  });

  it('preserves recorded measurements and fills generated future cells as a plan', () => {
    const recorded = { ...vital, timestamp: +now, weight: 79.4, temperature: 36.1 };
    const [day, future] = buildDiary({ ...variable, startDate: '2024-02-28' }, [], [], [recorded], now);
    expect(day.measurements[0]).toMatchObject({
      time: { value: '12:00', source: 'recorded' }, weight: { value: '79.4', source: 'recorded' },
      systolic: { value: '120', source: 'recorded' }, temperature: { value: '36.1', source: 'recorded' },
    });
    expect(future.planned).toBe(true);
    expect(future.exchanges.every(row => row.uf.source === 'average' && row.uf.value !== '')).toBe(true);
    expect(future.measurements[0].weight.value).toBe('77.25');
  });

  it.each([
    { seed: -1 }, { seed: 1.5 }, { ufStep: 0 }, { timeJitterMinutes: 721 },
    { ufRanges: [{ min: '-30', max: '' }] }, { ufRanges: [{ min: '20', max: '0' }] },
    { ufRanges: [{ min: '-2100', max: '0' }] },
    { systolicMin: '60' }, { diastolicMax: '' }, { temperatureMin: '38' },
    { temperatureMax: '43' }, { weightEnd: '19.9' }, { weightFluctuation: '-1' },
  ])('rejects invalid active distributions %j and ignores hidden options', override => {
    const distribution = { ...variable.distribution, ...override };
    expect(validateDiarySettings({ ...variable, distribution })).toBeTruthy();
    expect(validateDiarySettings({ ...variable, distribution: { ...distribution, enabled: false } })).toBeNull();
    expect(validateDiarySettings({ ...variable, distribution, fillMissing: false })).toBeNull();
  });
});

describe('full-period filling and pressure rounding', () => {
  const december18 = new Date(2026, 11, 18, 12);
  const monthSettings = { ...createDiarySettings(december18), fillMissing: true, averageUF: '150', fillVolume: '2000', systolic: '127', diastolic: '87', weight: '89', temperature: '36.6' };

  it('fills all 31 December days on December 18, preserving the original pressure reading', () => {
    const recorded = { id: 'real', date: '2026-12-18', timestamp: +december18, systolic: 127, diastolic: 87, weight: 0, temperature: 0 };
    const days = buildDiary(monthSettings, [], [], [recorded], december18);
    expect(days).toHaveLength(31);
    expect(days.filter(day => day.planned)).toHaveLength(13);
    expect(days.every(day => day.exchanges.length === 4 && day.exchanges.every(row => row.uf.value === '150'))).toBe(true);
    const last = days.at(-1)!;
    expect(last.date).toBe('2026-12-31');
    expect(last.measurements[0]).toMatchObject({ systolic: { value: '130', source: 'average' }, diastolic: { value: '90', source: 'average' }, weight: { value: '89' }, temperature: { value: '36.6' } });
    expect(days[17].measurements.find(row => row.id === 'real')).toMatchObject({ systolic: { value: '127', source: 'recorded' }, diastolic: { value: '87', source: 'recorded' } });
  });

  it('keeps future slots blank when filling is disabled', () => {
    const days = buildDiary({ ...monthSettings, fillMissing: false }, [], [], [], december18);
    expect(days.at(-1)?.planned).toBeUndefined();
    expect(days.at(-1)?.exchanges.every(row => row.uf.source === 'empty' && row.time.value === '')).toBe(true);
  });

  it('rounds every generated range pressure to tens within the configured bounds', () => {
    const distribution = { ...createDiaryDistribution(), enabled: true, systolicMin: '113', systolicMax: '147', diastolicMin: '73', diastolicMax: '97' };
    const days = buildDiary({ ...monthSettings, distribution }, [], [], [], december18);
    for (const reading of days.flatMap(day => day.measurements)) {
      const upper = Number(reading.systolic.value);
      const lower = Number(reading.diastolic.value);
      expect(upper % 10).toBe(0); expect(lower % 10).toBe(0);
      expect(upper).toBeGreaterThanOrEqual(113); expect(upper).toBeLessThanOrEqual(147);
      expect(lower).toBeGreaterThanOrEqual(73); expect(lower).toBeLessThanOrEqual(97);
      expect(upper).toBeGreaterThan(lower);
    }
  });

  it('rejects pressure defaults or ranges that cannot stay valid after rounding', () => {
    expect(validateDiarySettings({ ...monthSettings, systolic: '111', diastolic: '110' })).toMatch(/округления/);
    const distribution = { ...createDiaryDistribution(), enabled: true, systolicMin: '111', systolicMax: '119', diastolicMin: '60', diastolicMax: '70' };
    expect(validateDiarySettings({ ...monthSettings, distribution })).toMatch(/кратные 10/);
    expect(validateDiarySettings({ ...monthSettings, distribution: { ...distribution, systolicMin: '111', systolicMax: '139', diastolicMin: '110', diastolicMax: '138' } })).toMatch(/округления/);
  });
});

describe('specific default field validation', () => {
  it.each([
    ['weight', '19.9', 'Вес по умолчанию', '20–250 кг'],
    ['temperature', '34', 'Температура тела', '35–42 °C'],
    ['systolic', '251', 'Верхнее АД', '60–250 мм рт. ст.'],
    ['diastolic', '39', 'Нижнее АД', '40–150 мм рт. ст.'],
  ])('identifies %s, its entered value and the allowed bounds', (field, value, label, bounds) => {
    const error = validateDiarySettings({ ...settings, systolic: '120', diastolic: '80', [field]: value });
    expect(error).toContain(label);
    expect(error).toContain(value);
    expect(error).toContain(bounds);
  });

  it('ignores overridden defaults while using the selected ranges', () => {
    const input = {
      ...settings, averageUF: 'invalid', systolic: '999', diastolic: '10', temperature: '34',
      distribution: { ...createDiaryDistribution(1), enabled: true, ufRanges: [{ min: '100', max: '200' }],
        systolicMin: '110', systolicMax: '140', diastolicMin: '70', diastolicMax: '90', temperatureMin: '36.4', temperatureMax: '36.8' },
    };
    expect(validateDiarySettings(input)).toBeNull();
    const day = buildDiary(input, [], [], [], now)[0];
    const reading = day.measurements[0];
    expect(Number(reading.systolic.value)).toBeGreaterThanOrEqual(110);
    expect(Number(reading.systolic.value)).toBeLessThanOrEqual(140);
    expect(Number(reading.diastolic.value)).toBeGreaterThanOrEqual(70);
    expect(Number(reading.temperature.value)).toBeGreaterThanOrEqual(36.4);
    expect(Number(day.exchanges[0].uf.value)).toBeGreaterThanOrEqual(100);
    expect(validateDiarySettings({ ...input, distribution: { ...input.distribution, enabled: false } })).toBeTruthy();
  });
});
