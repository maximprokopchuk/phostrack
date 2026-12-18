import type { DialysisExchange } from './types';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(new Date(value).getTime());
}

function numericFields(record: Record<string, unknown>, fields: string[]) {
  return fields.every(key => record[key] == null || Number.isFinite(record[key]));
}

export function isFood(value: unknown): boolean {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string'
    && isTimestamp(value.timestamp) && Number.isFinite(value.phosphateMg)
    && numericFields(value, ['calories', 'proteinG', 'fatG', 'carbsG', 'potassiumMg', 'magnesiumMg', 'sodiumMg']);
}

export function isExchange(value: unknown): boolean {
  return isRecord(value) && isTimestamp(value.timestamp) && Number.isFinite(value.uf)
    && (value.id == null || typeof value.id === 'string')
    && numericFields(value, ['fillVolume', 'drainVolume'])
    && (value.solutionType == null || typeof value.solutionType === 'string');
}

export function isVitals(value: unknown): boolean {
  return isRecord(value) && typeof value.id === 'string' && typeof value.date === 'string'
    && (value.timestamp === undefined || isTimestamp(value.timestamp))
    && numericFields(value, ['weight', 'systolic', 'diastolic', 'temperature']);
}

export function hasUniqueIds(items: unknown[]): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    // Missing exchange ids get a stable per-occurrence id in normalizeExchanges.
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) continue;
    if (seen.has(item.id)) return false;
    seen.add(item.id);
  }
  return true;
}

export function isArrayOf(value: unknown, isValid: (item: unknown) => boolean): value is unknown[] {
  return Array.isArray(value) && value.every(isValid) && hasUniqueIds(value);
}

export function hasValidMeasurements(value: unknown): boolean {
  return isRecord(value) && (value.vitals == null || isVitals(value.vitals))
    && (value.vitalsHistory === undefined || isArrayOf(value.vitalsHistory, isVitals));
}

export function isDayRecord(value: unknown): boolean {
  return isRecord(value) && typeof value.id === 'string' && isTimestamp(value.dayStart)
    && isTimestamp(value.dayEnd) && isArrayOf(value.logs, isFood)
    && isArrayOf(value.exchanges, isExchange) && hasValidMeasurements(value)
    && numericFields(value, ['totalPhosphateMg', 'totalCalories', 'totalUF']);
}

// Legacy copies in the archive and live journal need the same identity.
// The occurrence distinguishes repeated identical exchanges in one list.
export function normalizeExchanges(items: DialysisExchange[]): DialysisExchange[] {
  const counts = new Map<string, number>();
  return items.map(item => {
    if (item.id) return item;
    const key = JSON.stringify([item.timestamp, item.fillVolume, item.drainVolume, item.uf, item.solutionType]);
    const occurrence = counts.get(key) ?? 0;
    counts.set(key, occurrence + 1);
    return { ...item, id: `legacy-exchange-${key}-${occurrence}` };
  });
}
