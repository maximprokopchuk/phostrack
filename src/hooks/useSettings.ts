import { useState, useEffect } from 'react';
import { PrimaryMetric, MetricLimits, ModelProvider } from '../types';
import { STORAGE_KEYS } from '../constants';
import { METRICS } from '../metrics';

const warning = 'Не удалось прочитать или сохранить настройки. Изменения могут не сохраниться после закрытия приложения.';

export function useSettings() {
  const [initial] = useState(() => {
    let failed = false;
    const read = (key: string) => {
      try { return { value: localStorage.getItem(key), ok: true }; }
      catch { failed = true; return { value: null, ok: false }; }
    };
    const savedLimits = read(STORAGE_KEYS.METRIC_LIMITS);
    let limits: MetricLimits | null = null;
    try {
      const parsed = JSON.parse(savedLimits.value ?? 'null');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        limits = {};
        for (const { key } of METRICS) {
          const value = parsed[key];
          if (typeof value === 'number' && Number.isFinite(value) && value > 0) limits[key] = value;
        }
      }
    } catch { /* Use legacy defaults for malformed data. */ }
    let limitsReadable = savedLimits.ok;
    if (!limits) {
      const phosphorus = read('phostrack_limit');
      const calories = read('phostrack_cal_limit');
      limitsReadable &&= phosphorus.ok && calories.ok;
      const legacy = (value: string | null, fallback: number) => {
        const number = Number(value);
        return Number.isFinite(number) && number > 0 ? number : fallback;
      };
      limits = { phosphorus: legacy(phosphorus.value, 800), calories: legacy(calories.value, 2000) };
    }
    const primary = read(STORAGE_KEYS.PRIMARY_METRIC);
    const provider = read(STORAGE_KEYS.MODEL_PROVIDER);
    return { limits, limitsReadable, primary, provider, failed };
  });
  const [settingsError, setSettingsError] = useState<string | null>(initial.failed ? warning : null);
  const [metricLimits, setMetricLimits] = useState<MetricLimits>(initial.limits);
  const [primaryMetric, setPrimaryMetricState] = useState<PrimaryMetric>(METRICS.find(metric => metric.key === initial.primary.value)?.key ?? 'calories');
  const [modelProvider, setModelProviderState] = useState<ModelProvider>(initial.provider.value === 'gemini' ? 'gemini' : 'llama');

  const save = (key: string, value: string, readable: boolean) => {
    if (!readable) { setSettingsError(warning); return; }
    try { localStorage.setItem(key, value); } catch { setSettingsError(warning); }
  };
  useEffect(() => {
    if (initial.limitsReadable) save(STORAGE_KEYS.METRIC_LIMITS, JSON.stringify(metricLimits), true);
  }, [metricLimits]);
  const setPrimaryMetric = (m: PrimaryMetric) => {
    setPrimaryMetricState(m);
    save(STORAGE_KEYS.PRIMARY_METRIC, m, initial.primary.ok);
  };
  const setModelProvider = (p: ModelProvider) => {
    setModelProviderState(p);
    save(STORAGE_KEYS.MODEL_PROVIDER, p, initial.provider.ok);
  };
  return { metricLimits, setMetricLimits, primaryMetric, setPrimaryMetric, modelProvider, setModelProvider, settingsError };
}
