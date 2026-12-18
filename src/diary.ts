import { addDays, differenceInCalendarDays, endOfMonth, format, isValid, parseISO, startOfMonth } from 'date-fns';
import type { DailyVitals, DayRecord, DialysisExchange } from './types';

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
}

export interface DiaryCell {
  value: string;
  source: 'recorded' | 'average' | 'manual' | 'empty';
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
  exchanges: DiaryExchange[];
  measurements: DiaryMeasurement[];
  diuresis?: DiaryCell;
}

const dateKey = (date: Date | number) => format(date, 'yyyy-MM-dd');

export function createDiarySettings(now = new Date()): DiarySettings {
  return {
    startDate: dateKey(startOfMonth(now)), endDate: dateKey(endOfMonth(now)), fillMissing: false,
    exchangeTimes: ['08:00', '12:00', '16:00', '20:00'], averageUF: '', fillVolume: '', solutionType: '',
    pressureCount: 2, systolic: '', diastolic: '', weightCount: 1, weight: '', temperatureCount: 1, temperature: '',
  };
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
    for (const key of ['averageUF', 'fillVolume', 'systolic', 'diastolic', 'temperature', 'weight'] as const) {
      const value = settings[key].trim();
      if (value && (!/^-?\d+(?:[.,]\d+)?$/.test(value) || !Number.isFinite(Number(value.replace(',', '.'))) ||
        (key !== 'averageUF' && Number(value.replace(',', '.')) <= 0))) return 'Проверьте числовые значения для заполнения.';
    }
    for (const [key, min, max] of [
      ['systolic', 60, 250], ['diastolic', 40, 150], ['temperature', 35, 42], ['weight', 20, 250],
    ] as const) {
      const raw = settings[key].trim();
      const value = Number(raw.replace(',', '.'));
      if (raw && (value < min || value > max)) return 'Средние показатели вне диапазона, допустимого в трекере.';
    }
    const upper = settings.systolic.trim();
    const lower = settings.diastolic.trim();
    if (upper || lower) {
      if (!/^\d+$/.test(upper) || !/^\d+$/.test(lower) || Number(upper) <= Number(lower)) {
        return 'Введите давление двумя целыми числами. Верхнее должно быть выше нижнего.';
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
  for (const slot of slots) {
    rows.push({ id: date + '-exchange-' + slot.index, time: average(slot.time), fillVolume: average(settings.fillVolume.replace(',', '.')),
      drainVolume: cell(), uf: average(settings.averageUF.replace(',', '.')), color: cell(), solutionType: average(settings.solutionType) });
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
  const count = Math.max(0, blankCount, fill && settings.systolic ? missingPressure : 0,
    fill && settings.weight ? missingWeight : 0, fill && settings.temperature ? missingTemperature : 0);
  const average = (value: string, needed: boolean) => cell(fill && needed ? value.replace(',', '.') : '', 'average');
  const template = Array.from({ length: count }, (_, i) => ({
    id: date + '-measurement-' + i, time: cell(),
    systolic: average(settings.systolic, i < missingPressure), diastolic: average(settings.diastolic, i < missingPressure),
    weight: average(settings.weight, i < missingWeight), temperature: average(settings.temperature, i < missingTemperature),
  }));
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
    for (const ex of day.exchanges ?? []) knownExchanges.set(ex.id, ex);
    if (day.vitals) addVitals([day.vitals]);
    addVitals(day.vitalsHistory ?? []);
  }
  for (const ex of exchanges) knownExchanges.set(ex.id, ex);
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
    const fill = settings.fillMissing && date <= today;
    const ex = (dailyExchanges.get(date) ?? []).sort((a, b) => a.timestamp - b.timestamp);
    const measurements = (dailyVitals.get(date) ?? []).sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    days.push({ date, diuresis: cell(), exchanges: exchangeRows(settings, ex, date, fill), measurements: measurementRows(settings, measurements, date, fill) });
    if (date === settings.endDate) break;
  }
  return days;
}
