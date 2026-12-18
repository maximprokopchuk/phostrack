import type { DiarySettings } from './diary';

export interface DiaryDistribution {
  enabled: boolean;
  seed: number;
  timeJitterMinutes: number;
  ufStep: number;
  ufRanges: { min: string; max: string }[];
  systolicMin: string;
  systolicMax: string;
  diastolicMin: string;
  diastolicMax: string;
  weightEnd: string;
  weightFluctuation: string;
  temperatureMin: string;
  temperatureMax: string;
}

export function createDiaryDistribution(exchangeCount = 4): DiaryDistribution {
  return {
    enabled: false, seed: 1, timeJitterMinutes: 0, ufStep: 10,
    ufRanges: Array.from({ length: exchangeCount }, () => ({ min: '', max: '' })),
    systolicMin: '', systolicMax: '', diastolicMin: '', diastolicMax: '',
    weightEnd: '', weightFluctuation: '', temperatureMin: '', temperatureMax: '',
  };
}

export const hasValue = (value: string) => value.trim() !== '';
export const numberValue = (value: string) => Number(value.trim().replace(',', '.'));

const isNumeric = (value: string) => /^-?\d+(?:[.,]\d+)?$/.test(value.trim()) && Number.isFinite(numberValue(value));

function rangeIsValid(min: string, max: string, lower: number, upper: number, integer = false) {
  if (!hasValue(min) && !hasValue(max)) return true;
  return isNumeric(min) && isNumeric(max) && numberValue(min) >= lower && numberValue(max) <= upper
    && numberValue(min) <= numberValue(max) && (!integer || /^\d+$/.test(min.trim()) && /^\d+$/.test(max.trim()));
}

export function validateDistribution(settings: DiarySettings): string | null {
  const d = settings.distribution;
  if (!d?.enabled) return null;
  if (!Number.isInteger(d.seed) || d.seed < 0 || d.seed > 0xffffffff) return 'Укажите целое число от 0 до 4294967295 для генерации.';
  if (!Number.isInteger(d.timeJitterMinutes) || d.timeJitterMinutes < 0 || d.timeJitterMinutes > 720) {
    return 'Укажите разброс времени от 0 до 720 минут целым числом.';
  }
  if (!Number.isInteger(d.ufStep) || d.ufStep < 1 || d.ufStep > 1000) return 'Укажите шаг УФ от 1 до 1000 мл целым числом.';
  for (const [index, time] of settings.exchangeTimes.entries()) {
    const range = d.ufRanges[index];
    if (!range) continue;
    if (!rangeIsValid(range.min, range.max, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)) {
      return `Проверьте диапазон УФ для обмена в ${time}.`;
    }
    const min = numberValue(range.min);
    const max = numberValue(range.max);
    if (min !== max && Math.ceil(min / d.ufStep) > Math.floor(max / d.ufStep)) {
      return `В диапазоне УФ для обмена в ${time} нет значения с выбранным округлением.`;
    }
  }
  const pressure = [d.systolicMin, d.systolicMax, d.diastolicMin, d.diastolicMax];
  if (pressure.some(hasValue) && (!pressure.every(hasValue)
      || !rangeIsValid(d.systolicMin, d.systolicMax, 60, 250, true)
      || !rangeIsValid(d.diastolicMin, d.diastolicMax, 40, 150, true)
      || numberValue(d.systolicMin) <= numberValue(d.diastolicMin)
      || numberValue(d.systolicMax) <= numberValue(d.diastolicMax))) {
    return 'Укажите обе границы верхнего и нижнего давления. Верхнее должно быть выше нижнего на каждой границе.';
  }
  if (pressure.some(hasValue)) {
    const upperMin = Math.ceil(numberValue(d.systolicMin) / 10);
    const upperMax = Math.floor(numberValue(d.systolicMax) / 10);
    const lowerMin = Math.ceil(numberValue(d.diastolicMin) / 10);
    const lowerMax = Math.floor(numberValue(d.diastolicMax) / 10);
    if (upperMin > upperMax || lowerMin > lowerMax) return 'Диапазон давления должен содержать значения, кратные 10.';
    if (upperMin <= lowerMin || upperMax <= lowerMax) return 'После округления до 10 верхнее давление должно оставаться выше нижнего на обеих границах.';
  }
  if (!rangeIsValid(d.temperatureMin, d.temperatureMax, 35, 42)) return 'Укажите диапазон температуры от 35 до 42 °C.';
  if (hasValue(d.weightEnd) && (!isNumeric(d.weightEnd) || numberValue(d.weightEnd) < 20 || numberValue(d.weightEnd) > 250)) {
    return 'Укажите конечный вес от 20 до 250 кг.';
  }
  if (hasValue(d.weightFluctuation) && (!isNumeric(d.weightFluctuation) || numberValue(d.weightFluctuation) < 0
      || numberValue(d.weightFluctuation) > 20)) return 'Укажите колебание веса от 0 до 20 кг.';
  if ((hasValue(d.weightEnd) || numberValue(d.weightFluctuation) > 0) && !hasValue(settings.weight)) {
    return 'Укажите начальный вес для расчёта тренда.';
  }
  if (settings.startDate === settings.endDate && hasValue(d.weightEnd) && numberValue(settings.weight) !== numberValue(d.weightEnd)) {
    return 'Выберите несколько дней, чтобы начальный и конечный вес могли различаться.';
  }
  return null;
}

// Hash the full key separately for each field so omitted rows don't advance a shared random sequence.
export function sample(seed: number, date: string, slot: number, field: string): number {
  let hash = 2166136261;
  for (const char of `${seed}:${date}:${slot}:${field}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

export function interpolate(min: number, max: number, q: number): number {
  return min * (1 - q) + max * q;
}

export function sampleUF(min: number, max: number, step: number, q: number): number {
  if (min === max) return min;
  const first = Math.ceil(min / step);
  const last = Math.floor(max / step);
  return (first + Math.floor(q * (last - first + 1))) * step;
}
