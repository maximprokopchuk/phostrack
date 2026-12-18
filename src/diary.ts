import { normalizeExchanges } from './storageValidation';
import { addDays, differenceInCalendarDays, endOfMonth, format, isValid, parseISO, startOfMonth } from 'date-fns';
import type { DailyVitals, DayRecord, DialysisExchange } from './types';

import { createDiaryDistribution, hasValue, interpolate, numberValue, sample, sampleUF, validateDistribution } from './diaryDistribution';
import type { DiaryDistribution } from './diaryDistribution';

export { createDiaryDistribution } from './diaryDistribution';
export type { DiaryDistribution } from './diaryDistribution';

export interface DiarySettings {
  startDate: string;
  endDate: string;
  fillMissing: boolean;
  exchangeTimes: string[];
  averageUF: string;
  fillVolume: string;
  solutionType: string;
  pressureCount: number;
  systolic: string;
  diastolic: string;
  weightCount: number;
  weight: string;
  temperatureCount: number;
  temperature: string;
  distribution?: DiaryDistribution;
}

export interface DiaryCell {
  value: string;
  source: 'recorded' | 'average' | 'manual' | 'empty';
  estimated?: boolean;
}

export interface DiaryExchange {
  id: string;
  time: DiaryCell;
  fillVolume: DiaryCell;
  drainVolume: DiaryCell;
  uf: DiaryCell;
  solutionType: DiaryCell;
  color?: DiaryCell;
}

export interface DiaryMeasurement {
  id: string;
  time: DiaryCell;
  systolic: DiaryCell;
  diastolic: DiaryCell;
  weight: DiaryCell;
  temperature: DiaryCell;
}

export interface DiaryDay {
  date: string;
  planned?: boolean;
  exchanges: DiaryExchange[];
  measurements: DiaryMeasurement[];
  diuresis?: DiaryCell;
}

const dateKey = (date: Date | number) => format(date, 'yyyy-MM-dd');

export function createDiarySettings(now = new Date()): DiarySettings {
  return {
    startDate: dateKey(startOfMonth(now)), endDate: dateKey(endOfMonth(now)), fillMissing: false,
    exchangeTimes: ['08:00', '12:00', '16:00', '20:00'], averageUF: '', fillVolume: '', solutionType: '',
    distribution: createDiaryDistribution(),
    pressureCount: 2, systolic: '', diastolic: '', weightCount: 1, weight: '', temperatureCount: 1, temperature: '',
  };
}

export type DiaryDefaultField = 'averageUF' | 'fillVolume' | 'systolic' | 'diastolic' | 'temperature' | 'weight';

export function getActiveDiaryDefaults(settings: DiarySettings): Record<DiaryDefaultField, boolean> {
  const d = settings.distribution?.enabled ? settings.distribution : undefined;
  const pressureRange = d && [d.systolicMin, d.systolicMax, d.diastolicMin, d.diastolicMax].every(hasValue);
  const temperatureRange = d && hasValue(d.temperatureMin) && hasValue(d.temperatureMax);
  return {
    averageUF: !d || settings.exchangeTimes.some((_, i) => !d.ufRanges[i] || !hasValue(d.ufRanges[i].min) || !hasValue(d.ufRanges[i].max)),
    fillVolume: true, weight: true, systolic: !pressureRange, diastolic: !pressureRange, temperature: !temperatureRange,
  };
}

export function getDiaryDefaultFieldErrors(settings: DiarySettings): Partial<Record<DiaryDefaultField, string>> {
  if (!settings.fillMissing) return {};
  const active = getActiveDiaryDefaults(settings);
  const errors: Partial<Record<DiaryDefaultField, string>> = {};
  const fields: { key: DiaryDefaultField; label: string; unit: string; min?: number; max?: number }[] = [
    { key: 'averageUF', label: 'УФ за обмен', unit: 'мл' },
    { key: 'fillVolume', label: 'Объём заливки', unit: 'мл', min: 0 },
    { key: 'systolic', label: 'Верхнее АД', unit: 'мм рт. ст.', min: 60, max: 250 },
    { key: 'diastolic', label: 'Нижнее АД', unit: 'мм рт. ст.', min: 40, max: 150 },
    { key: 'temperature', label: 'Температура тела', unit: '°C', min: 35, max: 42 },
    { key: 'weight', label: settings.distribution?.enabled ? 'Вес в начале периода' : 'Вес по умолчанию', unit: 'кг', min: 20, max: 250 },
  ];
  for (const { key, label, unit, min, max } of fields) {
    const raw = settings[key].trim();
    if (!active[key] || !raw) continue;
    const value = numberValue(raw);
    if (!/^-?\d+(?:[.,]\d+)?$/.test(raw) || !Number.isFinite(value)) {
      errors[key] = `${label}: «${raw}». Укажите число в ${unit}.`;
    } else if (max !== undefined && (value < min! || value > max)) {
      errors[key] = `${label}: ${raw} ${unit}. Допустимо в форме: ${min}–${max} ${unit}.`;
    } else if (key === 'fillVolume' && value <= 0) {
      errors[key] = `${label}: ${raw} ${unit}. Укажите объём больше 0 мл или оставьте поле пустым.`;
    } else if ((key === 'systolic' || key === 'diastolic') && !Number.isInteger(value)) {
      errors[key] = `${label}: ${raw} ${unit}. Укажите целое число.`;
    }
  }
  return errors;
}

export function validateDiarySettings(settings: DiarySettings): string | null {
  for (const date of [settings.startDate, settings.endDate]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValid(parseISO(date))) return 'Укажите корректные даты.';
  }
  const span = differenceInCalendarDays(parseISO(settings.endDate), parseISO(settings.startDate));
  if (span < 0 || span >= 366) return 'Выберите период от 1 до 366 дней.';
  const times = settings.exchangeTimes;
  if (times.length < 1 || times.length > 12) return 'Укажите от 1 до 12 обменов.';
  if (settings.fillMissing && times.some(time => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    return 'Укажите время каждого обмена (от 1 до 12 в день).';
  }
  const counts = [settings.pressureCount, settings.weightCount, settings.temperatureCount];
  if (counts.some(count => !Number.isInteger(count) || count < 1 || count > 8)) return 'Укажите от 1 до 8 измерений.';
  if (settings.fillMissing) {
    if (new Set(times).size !== times.length) return 'Время обменов должно различаться.';
    const fieldError = Object.values(getDiaryDefaultFieldErrors(settings))[0];
    if (fieldError) return fieldError;
    const upper = settings.systolic.trim();
    const lower = settings.diastolic.trim();
    if (getActiveDiaryDefaults(settings).systolic && (upper || lower)) {
      if (!/^\d+$/.test(upper) || !/^\d+$/.test(lower) || Number(upper) <= Number(lower)) {
        return 'Введите давление двумя целыми числами. Верхнее должно быть выше нижнего.';
      }
      const hasPressureRange = settings.distribution?.enabled && hasValue(settings.distribution.systolicMin);
      if (!hasPressureRange && Math.round(Number(upper) / 10) <= Math.round(Number(lower) / 10)) {
        return 'После округления давления до 10 верхнее значение должно быть выше нижнего.';
      }
    }
    const error = validateDistribution(settings);
    if (error) return error;
    if (hasValue(settings.fillVolume)) {
      for (const [index, time] of times.entries()) {
        const range = settings.distribution?.enabled ? settings.distribution.ufRanges[index] : undefined;
        const minimum = range && hasValue(range.min) ? range.min : settings.averageUF;
        const drain = numberValue(settings.fillVolume) + numberValue(minimum);
        const maximumDrain = numberValue(settings.fillVolume) + numberValue(range && hasValue(range.max) ? range.max : minimum);
        if (drain < 0 || !Number.isFinite(maximumDrain)) return `Проверьте объём слива для обмена в ${time}.`;
      }
    }
  }
  return null;
}

function cell(value?: string | number, source: DiaryCell['source'] = 'recorded'): DiaryCell {
  const text = value == null ? '' : String(value).trim();
  return text ? { value: text, source } : { value: '', source: 'empty' };
}

export function diaryCellText(cell: DiaryCell): string {
  if (!cell.value.trim()) return '—';
  return cell.value + (cell.source === 'average' ? '*' : cell.source === 'manual' ? '†' : '');
}

function minutes(time: string) {
  const [hours, mins] = time.split(':').map(Number);
  return hours * 60 + mins;
}

function exchangeRows(settings: DiarySettings, real: DialysisExchange[], date: string, fill: boolean): DiaryExchange[] {
  const slots = settings.exchangeTimes.map((time, index) => ({ index, time }));
  const rows = real.map(ex => {
    const time = format(ex.timestamp, 'HH:mm');
    if (slots.length) {
      const closest = slots.reduce((best, slot) => Math.abs(minutes(slot.time) - minutes(time)) <
        Math.abs(minutes(best.time) - minutes(time)) ? slot : best);
      slots.splice(slots.indexOf(closest), 1);
    }
    return { id: ex.id, time: cell(time), fillVolume: cell(ex.fillVolume), drainVolume: cell(ex.drainVolume),
      uf: cell(ex.uf), color: cell(), solutionType: cell(ex.solutionType) };
  });
  const average = (value: string) => cell(fill ? value : '', 'average');
  const distribution = settings.distribution?.enabled ? settings.distribution : undefined;
  for (const slot of slots) {
    let time = slot.time;
    let uf = settings.averageUF.replace(',', '.');
    if (fill && distribution) {
      const range = distribution.ufRanges[slot.index];
      if (range && hasValue(range.min)) {
        const q = sample(distribution.seed, date, slot.index, 'uf');
        uf = String(sampleUF(numberValue(range.min), numberValue(range.max), distribution.ufStep, q));
      }
      const jitter = distribution.timeJitterMinutes;
      if (jitter) {
        const low = Math.max(0, minutes(time) - jitter);
        const high = Math.min(1439, minutes(time) + jitter);
        const minute = low + Math.floor(sample(distribution.seed, date, slot.index, 'time') * (high - low + 1));
        time = [Math.floor(minute / 60), minute % 60].map(value => String(value).padStart(2, '0')).join(':');
      }
    }
    const fillVolume = settings.fillVolume.replace(',', '.');
    const drainVolume = hasValue(fillVolume) && hasValue(uf)
      ? String(Number((numberValue(fillVolume) + numberValue(uf)).toPrecision(15))) : '';
    rows.push({ id: date + '-exchange-' + slot.index, time: average(time), fillVolume: average(fillVolume),
      drainVolume: average(drainVolume), uf: average(uf), color: cell(), solutionType: average(settings.solutionType) });
  }
  return rows.sort((a, b) => (a.time.value || '24:00').localeCompare(b.time.value || '24:00'));
}

function measurementRows(settings: DiarySettings, real: DailyVitals[], date: string, fill: boolean): DiaryMeasurement[] {
  const recorded = real.map(v => ({
    id: v.id, time: cell(v.timestamp !== undefined && isValid(v.timestamp) ? format(v.timestamp, 'HH:mm') : ''),
    systolic: cell(v.systolic || ''), diastolic: cell(v.diastolic || ''),
    weight: cell(v.weight || ''), temperature: cell(v.temperature || ''),
  }));
  const missingPressure = settings.pressureCount - real.filter(v => v.systolic || v.diastolic).length;
  const missingWeight = settings.weightCount - real.filter(v => v.weight).length;
  const missingTemperature = settings.temperatureCount - real.filter(v => v.temperature).length;
  const blankCount = Math.max(settings.pressureCount, settings.weightCount, settings.temperatureCount) - real.length;
  const distribution = fill && settings.distribution?.enabled ? settings.distribution : undefined;
  const pressureRange = distribution && hasValue(distribution.systolicMin);
  const temperatureRange = distribution && hasValue(distribution.temperatureMin);
  const count = Math.max(0, blankCount, fill && (settings.systolic || pressureRange) ? missingPressure : 0,
    fill && settings.weight ? missingWeight : 0, fill && (settings.temperature || temperatureRange) ? missingTemperature : 0);
  const average = (value: string, needed: boolean) => cell(fill && needed ? value.replace(',', '.') : '', 'average');
  const template = Array.from({ length: count }, (_, i) => {
    let { systolic, diastolic, weight, temperature } = settings;
    if (hasValue(systolic)) systolic = String(Math.round(numberValue(systolic) / 10) * 10);
    if (hasValue(diastolic)) diastolic = String(Math.round(numberValue(diastolic) / 10) * 10);
    if (distribution && pressureRange && i < missingPressure) {
      const q = sample(distribution.seed, date, i, 'pressure');
      const systolicMin = Math.ceil(numberValue(distribution.systolicMin) / 10);
      const diastolicMin = Math.ceil(numberValue(distribution.diastolicMin) / 10);
      const systolicMax = Math.floor(numberValue(distribution.systolicMax) / 10);
      const diastolicMax = Math.floor(numberValue(distribution.diastolicMax) / 10);
      systolic = String((systolicMin + Math.round((systolicMax - systolicMin) * q)) * 10);
      diastolic = String((diastolicMin + Math.round((diastolicMax - diastolicMin) * q)) * 10);
    }
    if (distribution && temperatureRange && i < missingTemperature) {
      const q = sample(distribution.seed, date, i, 'temperature');
      const min = numberValue(distribution.temperatureMin);
      const max = numberValue(distribution.temperatureMax);
      const rounded = Math.round(interpolate(min, max, q) * 10) / 10;
      temperature = String(Math.max(min, Math.min(max, rounded)));
    }
    if (distribution && hasValue(weight) && i < missingWeight) {
      const span = differenceInCalendarDays(parseISO(settings.endDate), parseISO(settings.startDate));
      const elapsed = differenceInCalendarDays(parseISO(date), parseISO(settings.startDate));
      if (elapsed === span && hasValue(distribution.weightEnd)) {
        weight = distribution.weightEnd;
      } else if (elapsed > 0 && elapsed < span) {
        const amplitude = numberValue(distribution.weightFluctuation);
        if (hasValue(distribution.weightEnd) || amplitude > 0) {
          const progress = elapsed / span;
          const target = interpolate(numberValue(weight), hasValue(distribution.weightEnd) ? numberValue(distribution.weightEnd) : numberValue(weight), progress);
          const envelope = amplitude * Math.sin(Math.PI * progress);
          const deviation = (sample(distribution.seed, date, i, 'weight') * 2 - 1) * envelope;
          const min = Math.max(20, Math.ceil((target - envelope) * 10) / 10);
          const max = Math.min(250, Math.floor((target + envelope) * 10) / 10);
          const rounded = Math.round((target + deviation) * 10) / 10;
          weight = String(min <= max ? Math.max(min, Math.min(max, rounded)) : rounded);
        }
      }
    }
    return {
      id: date + '-measurement-' + i, time: cell(),
      systolic: average(systolic, i < missingPressure), diastolic: average(diastolic, i < missingPressure),
      weight: average(weight, i < missingWeight), temperature: average(temperature, i < missingTemperature),
    };
  });
  return [...recorded, ...template];
}

export function buildDiary(settings: DiarySettings, history: DayRecord[], exchanges: DialysisExchange[], vitals: DailyVitals[], now = new Date()): DiaryDay[] {
  const error = validateDiarySettings(settings);
  if (error) throw new RangeError(error);
  const knownExchanges = new Map<string, DialysisExchange>();
  const knownVitals = new Map<string, DailyVitals>();
  function addVitals(values: DailyVitals[]) {
    for (const v of values) knownVitals.set(isValid(v.timestamp) ? v.id : 'legacy-' + v.date, v);
  }
  for (const day of history.slice().reverse()) {
    for (const ex of normalizeExchanges(day.exchanges ?? [])) knownExchanges.set(ex.id, ex);
    if (day.vitals) addVitals([day.vitals]);
    addVitals(day.vitalsHistory ?? []);
  }
  for (const ex of normalizeExchanges(exchanges)) knownExchanges.set(ex.id, ex);
  addVitals(vitals);
  const dailyExchanges = new Map<string, DialysisExchange[]>();
  const dailyVitals = new Map<string, DailyVitals[]>();
  function group<T>(map: Map<string, T[]>, date: string, item: T) {
    if (!map.has(date)) map.set(date, []);
    map.get(date)!.push(item);
  }
  for (const ex of knownExchanges.values()) if (isValid(ex.timestamp)) group(dailyExchanges, dateKey(ex.timestamp), ex);
  for (const v of knownVitals.values()) group(dailyVitals, v.timestamp !== undefined && isValid(v.timestamp) ? dateKey(v.timestamp) : v.date, v);
  const days: DiaryDay[] = [];
  const today = dateKey(now);
  for (let cursor = parseISO(settings.startDate); dateKey(cursor) <= settings.endDate; cursor = addDays(cursor, 1)) {
    const date = dateKey(cursor);
    const fill = settings.fillMissing;
    const ex = (dailyExchanges.get(date) ?? []).sort((a, b) => a.timestamp - b.timestamp);
    const measurements = (dailyVitals.get(date) ?? []).sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    days.push({ date, ...(fill && date > today ? { planned: true } : {}), diuresis: cell(), exchanges: exchangeRows(settings, ex, date, fill), measurements: measurementRows(settings, measurements, date, fill) });
    if (date === settings.endDate) break;
  }
  return days;
}
