import { useState, useEffect } from 'react';
import { PrimaryMetric, MetricLimits, ModelProvider } from '../types';
import { STORAGE_KEYS } from '../constants';
import { METRICS } from '../metrics';

function readLegacyLimit(key: string, defaultLimit: number): number {
  const storedLimit = Number(localStorage.getItem(key));
  return Number.isFinite(storedLimit) && storedLimit > 0 ? storedLimit : defaultLimit;
}

export function useSettings() {
  const [metricLimits, setMetricLimits] = useState<MetricLimits>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.METRIC_LIMITS);
      const parsed = JSON.parse(saved ?? 'null');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const limits: MetricLimits = {};
        for (const { key } of METRICS) {
          const value = parsed[key];
          if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
            limits[key] = value;
          }
        }
        return limits;
      }
    } catch {}
    return {
      phosphorus: readLegacyLimit('phostrack_limit', 800),
      calories: readLegacyLimit('phostrack_cal_limit', 2000),
    };
  });

  const [primaryMetric, setPrimaryMetricState] = useState<PrimaryMetric>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.PRIMARY_METRIC);
    return METRICS.find(metric => metric.key === saved)?.key ?? 'calories';
  });

  const [modelProvider, setModelProviderState] = useState<ModelProvider>(() =>
    localStorage.getItem(STORAGE_KEYS.MODEL_PROVIDER) === 'gemini' ? 'gemini' : 'llama'
  );

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.METRIC_LIMITS, JSON.stringify(metricLimits));
  }, [metricLimits]);

  const setPrimaryMetric = (m: PrimaryMetric) => {
    setPrimaryMetricState(m);
    localStorage.setItem(STORAGE_KEYS.PRIMARY_METRIC, m);
  };

  const setModelProvider = (p: ModelProvider) => {
    setModelProviderState(p);
    localStorage.setItem(STORAGE_KEYS.MODEL_PROVIDER, p);
  };

  return { metricLimits, setMetricLimits, primaryMetric, setPrimaryMetric, modelProvider, setModelProvider };
}
