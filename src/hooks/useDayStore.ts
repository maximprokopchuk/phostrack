import { useState, useEffect, useMemo, useRef } from 'react';
import { FoodItem, DailyStats, PhosphateEstimate, DayRecord, DialysisExchange, DailyVitals, MetricLimits } from '../types';
import { STORAGE_KEYS } from '../constants';
import { startOfDay, format, parseISO } from 'date-fns';
import { isArrayOf, isDayRecord, isExchange, isFood, isTimestamp, isVitals, normalizeExchanges } from '../storageValidation';

const storageErrorMessage = 'Не удалось прочитать или сохранить дневник. Проверьте данные в хранилище браузера.';

function resolveDayStart(raw: string | null, fallback: number): number {
  const saved = Number(raw);
  return isTimestamp(saved) && saved > 0 ? saved : fallback;
}

function readArray<T>(raw: string | null, isValid: (item: unknown) => boolean): T[] {
  const saved: unknown = raw === null ? [] : JSON.parse(raw);
  if (!isArrayOf(saved, isValid)) throw new Error(storageErrorMessage);
  return saved as T[];
}

function activeDay(rawStart: string | null, logs: FoodItem[], history: DayRecord[], exchanges: DialysisExchange[], vitals: DailyVitals[]) {
  const archived = new Set(history.flatMap(day => day.logs.map(log => log.id)));
  const active = logs.filter(log => !archived.has(log.id));
  const saved = resolveDayStart(rawStart, 0);
  // Exchange and vital lists retain closed intervals. Never replay these on recovery.
  const afterArchive = history.reduce((start, day) => Math.max(start, day.dayEnd + 1), 0);
  if (saved) return { dayStart: Math.max(saved, afterArchive), logs: active };
  const archivedVitals = new Set(history.flatMap(day => [
    ...(day.vitalsHistory ?? []), ...(day.vitals ? [day.vitals] : []),
  ].map(vital => vital.id)));
  let earliest = startOfDay(new Date()).getTime();
  for (const item of [...active, ...exchanges, ...vitals]) {
    if ('date' in item && archivedVitals.has(item.id)) continue;
    const time = item.timestamp ?? ('date' in item ? parseISO(item.date).getTime() : NaN);
    if (time >= afterArchive) earliest = Math.min(earliest, time);
  }
  const dayStart = Math.max(afterArchive, startOfDay(earliest).getTime());
  return { dayStart, logs: active };
}

function readStorage() {
  const raw = {
    start: localStorage.getItem(STORAGE_KEYS.DAY_START),
    logs: localStorage.getItem(STORAGE_KEYS.LOGS),
    history: localStorage.getItem(STORAGE_KEYS.DAY_HISTORY),
  };
  const logs = readArray<FoodItem>(raw.logs, isFood);
  const dayHistory = readArray<DayRecord>(raw.history, isDayRecord);
  const exchanges = normalizeExchanges(readArray<DialysisExchange>(localStorage.getItem(STORAGE_KEYS.EXCHANGES), isExchange));
  const vitals = readArray<DailyVitals>(localStorage.getItem(STORAGE_KEYS.VITALS), isVitals);
  const day = activeDay(raw.start, logs, dayHistory, exchanges, vitals);
  // A non-archived log outside an explicit interval cannot be discarded or silently reassigned.
  if (day.logs.some(log => log.timestamp < day.dayStart)) throw new Error(storageErrorMessage);
  return { raw, dayHistory, exchanges, vitals, ...day };
}

function saveClosedDay(
  nextDay: { dayStart: number; dayHistory: DayRecord[] },
  raw: ReturnType<typeof readStorage>['raw'],
) {
  const changes = [
    { key: STORAGE_KEYS.DAY_HISTORY, previous: raw.history, value: JSON.stringify(nextDay.dayHistory) },
    { key: STORAGE_KEYS.LOGS, previous: raw.logs, value: '[]' },
    { key: STORAGE_KEYS.DAY_START, previous: raw.start, value: String(nextDay.dayStart) },
  ];
  const written: typeof changes = [];
  try {
    for (const change of changes) {
      localStorage.setItem(change.key, change.value);
      written.push(change);
    }
  } catch (error) {
    for (const { key, previous } of written.reverse()) {
      try {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      } catch {
        // Keep attempting to restore the previous values if one restoration fails.
      }
    }
    throw error;
  }
}

export function useDayStore(metricLimits: MetricLimits) {
  const [day, setDay] = useState(() => {
    let failed = false;
    const read = <T,>(readValue: () => T, fallback: T): T => {
      try {
        return readValue();
      } catch {
        failed = true;
        return fallback;
      }
    };
    const savedStart = read(() => localStorage.getItem(STORAGE_KEYS.DAY_START), null);
    const logs = read(() => readArray<FoodItem>(localStorage.getItem(STORAGE_KEYS.LOGS), isFood), []);
    const dayHistory = read(() => readArray<DayRecord>(localStorage.getItem(STORAGE_KEYS.DAY_HISTORY), isDayRecord), []);
    const exchanges = read(() => readArray<DialysisExchange>(localStorage.getItem(STORAGE_KEYS.EXCHANGES), isExchange), []);
    const vitals = read(() => readArray<DailyVitals>(localStorage.getItem(STORAGE_KEYS.VITALS), isVitals), []);
    const active = activeDay(savedStart, logs, dayHistory, exchanges, vitals);
    if (active.logs.some(log => log.timestamp < active.dayStart)) failed = true;
    return {
      ...active,
      dayHistory,
      storageError: failed ? storageErrorMessage : null,
    };
  });
  const currentDay = useRef(day);
  const { dayStart, logs, dayHistory, storageError } = day;

  const publish = (nextDay: typeof day) => {
    currentDay.current = nextDay;
    setDay(nextDay);
  };

  useEffect(() => {
    const keys: string[] = [STORAGE_KEYS.DAY_START, STORAGE_KEYS.DAY_HISTORY, STORAGE_KEYS.LOGS, STORAGE_KEYS.EXCHANGES, STORAGE_KEYS.VITALS];
    const sync = (event: StorageEvent) => {
      if (event.key !== null && !keys.includes(event.key)) return;
      try {
        const { dayStart, logs, dayHistory } = readStorage();
        publish({ dayStart, logs, dayHistory, storageError: null });
      } catch {
        publish({ ...currentDay.current, storageError: storageErrorMessage });
      }
    };
    window.addEventListener('storage', sync);
    const cleanup = () => window.removeEventListener('storage', sync);
    if (currentDay.current.storageError) return cleanup;
    try {
      const savedStart = localStorage.getItem(STORAGE_KEYS.DAY_START);
      if (resolveDayStart(savedStart, 0) < currentDay.current.dayStart) {
        localStorage.setItem(STORAGE_KEYS.DAY_START, String(currentDay.current.dayStart));
      }
    } catch {
      const failedDay = { ...currentDay.current, storageError: storageErrorMessage };
      currentDay.current = failedDay;
      setDay(failedDay);
    }
    return cleanup;
  }, []);

  const withStorage = (operation: (saved: ReturnType<typeof readStorage>) => void) => {
    try {
      operation(readStorage());
      return true;
    } catch {
      publish({ ...currentDay.current, storageError: storageErrorMessage });
      return false;
    }
  };

  const updateLogs = (update: (logs: FoodItem[], dayStart: number) => FoodItem[]) => withStorage(saved => {
    const { dayStart } = saved;
    const logs = update(saved.logs, dayStart);
    localStorage.setItem(STORAGE_KEYS.DAY_START, String(dayStart));
    localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(logs));
    publish({ dayStart, dayHistory: saved.dayHistory, logs, storageError: null });
  });

  const stats: DailyStats = useMemo(() => {
    const phosphorLimit = metricLimits.phosphorus ?? 800;
    const totalMg = logs.reduce((sum, item) => sum + item.phosphateMg, 0);
    return {
      totalMg,
      limitMg: phosphorLimit,
      remainingMg: Math.max(0, phosphorLimit - totalMg),
      percentage: (totalMg / phosphorLimit) * 100,
      totalCalories: logs.reduce((sum, item) => sum + (item.calories || 0), 0),
      calorieLimit: metricLimits.calories ?? 2000,
      totalProtein: logs.reduce((sum, item) => sum + (item.proteinG || 0), 0),
      totalFat: logs.reduce((sum, item) => sum + (item.fatG || 0), 0),
      totalCarbs: logs.reduce((sum, item) => sum + (item.carbsG || 0), 0),
      totalPotassium: logs.reduce((sum, item) => sum + (item.potassiumMg || 0), 0),
      totalMagnesium: logs.reduce((sum, item) => sum + (item.magnesiumMg || 0), 0),
      totalSodium: logs.reduce((sum, item) => sum + (item.sodiumMg || 0), 0),
    };
  }, [logs, metricLimits]);

  const addFood = (estimate: PhosphateEstimate) => updateLogs((logs, dayStart) => {
    const newItem: FoodItem = {
      id: crypto.randomUUID(),
      name: estimate.foodName,
      phosphateMg: estimate.phosphateMg,
      calories: estimate.calories,
      proteinG: estimate.proteinG,
      fatG: estimate.fatG,
      carbsG: estimate.carbsG,
      potassiumMg: estimate.potassiumMg,
      magnesiumMg: estimate.magnesiumMg,
      sodiumMg: estimate.sodiumMg,
      amountGrams: 0,
      timestamp: Math.max(Date.now(), dayStart),
    };
    return [newItem, ...logs];
  });

  const deleteFood = (id: string) => {
    return updateLogs(logs => logs.filter(item => item.id !== id));
  };

  const closeDay = () => withStorage(saved => {
    const { dayStart } = saved;
    const { dayHistory } = saved;
    const dayLogs = saved.logs;
    const now = Math.max(Date.now(), dayStart, dayLogs[0]?.timestamp ?? dayStart);
    const dayExchanges = saved.exchanges
      .filter(exchange => exchange?.timestamp >= dayStart && exchange.timestamp <= now);
    const dateStart = format(dayStart, 'yyyy-MM-dd');
    const dateEnd = format(now, 'yyyy-MM-dd');
    const archivedVitalIds = new Set(dayHistory.flatMap(record =>
      (record.vitalsHistory ?? (record.vitals ? [record.vitals] : [])).map(vital => vital.id)
    ));
    const vitalsHistory = saved.vitals
      .filter(vital => {
        if (typeof vital.timestamp === 'number') {
          return vital.timestamp >= dayStart && vital.timestamp <= now;
        }
        return vital.date >= dateStart && vital.date <= dateEnd && !archivedVitalIds.has(vital.id);
      })
      .sort((a, b) => a.date.localeCompare(b.date) || (a.timestamp ?? 0) - (b.timestamp ?? 0));

    const record: DayRecord = {
      id: crypto.randomUUID(),
      dayStart,
      dayEnd: now,
      logs: dayLogs,
      exchanges: dayExchanges,
      vitals: vitalsHistory[vitalsHistory.length - 1] ?? null,
      vitalsHistory,
      totalPhosphateMg: dayLogs.reduce((s, l) => s + l.phosphateMg, 0),
      totalCalories: dayLogs.reduce((s, l) => s + (l.calories || 0), 0),
      totalUF: dayExchanges.reduce((s, e) => s + e.uf, 0),
    };

    const nextDay = {
      dayHistory: [record, ...dayHistory],
      dayStart: now + 1,
      logs: [],
      storageError: null,
    };
    saveClosedDay(nextDay, saved.raw);
    publish(nextDay);
  });

  return { logs, stats, dayStart, dayHistory, storageError, addFood, deleteFood, closeDay };
}
