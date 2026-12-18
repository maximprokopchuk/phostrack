import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSettings } from './useSettings';

describe('useSettings', () => {
  it('falls back to a known model provider for invalid saved values', () => {
    localStorage.setItem('phostrack_model_provider', 'invalid');
    const { result } = renderHook(() => useSettings());
    expect(result.current.modelProvider).toBe('llama');
  });
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('ignores malformed settings and unknown metrics', () => {
    localStorage.setItem('phostrack_metric_limits', '{"calories":0,"protein":60,"phosphorus":"600"}');
    localStorage.setItem('phostrack_primary_metric', 'unknown');
    const { result } = renderHook(() => useSettings());
    expect(result.current.metricLimits).toEqual({ protein: 60 });
    expect(result.current.primaryMetric).toBe('calories');
  });

  it('migrates valid legacy settings when the saved limits are null', () => {
    localStorage.setItem('phostrack_metric_limits', 'null');
    localStorage.setItem('phostrack_limit', '700');
    localStorage.setItem('phostrack_cal_limit', 'invalid');
    const { result } = renderHook(() => useSettings());
    expect(result.current.metricLimits).toEqual({ phosphorus: 700, calories: 2000 });
  });

  it('returns default limits when nothing in localStorage', () => {
    const { result } = renderHook(() => useSettings());
    expect(result.current.metricLimits.phosphorus).toBe(800);
    expect(result.current.metricLimits.calories).toBe(2000);
  });

  it('reads saved metricLimits from localStorage', () => {
    localStorage.setItem('phostrack_metric_limits', JSON.stringify({ phosphorus: 600, calories: 1800 }));
    const { result } = renderHook(() => useSettings());
    expect(result.current.metricLimits.phosphorus).toBe(600);
    expect(result.current.metricLimits.calories).toBe(1800);
  });

  it('defaults primaryMetric to calories', () => {
    const { result } = renderHook(() => useSettings());
    expect(result.current.primaryMetric).toBe('calories');
  });

  it('reads primaryMetric from localStorage', () => {
    localStorage.setItem('phostrack_primary_metric', 'phosphorus');
    const { result } = renderHook(() => useSettings());
    expect(result.current.primaryMetric).toBe('phosphorus');
  });

  it('setPrimaryMetric updates state and persists to localStorage', () => {
    const { result } = renderHook(() => useSettings());
    act(() => {
      result.current.setPrimaryMetric('protein');
    });
    expect(result.current.primaryMetric).toBe('protein');
    expect(localStorage.getItem('phostrack_primary_metric')).toBe('protein');
  });

  it('setMetricLimits persists to localStorage', () => {
    const { result } = renderHook(() => useSettings());
    act(() => {
      result.current.setMetricLimits({ phosphorus: 700 });
    });
    expect(JSON.parse(localStorage.getItem('phostrack_metric_limits')!)).toEqual({ phosphorus: 700 });
  });
  it('keeps unreadable keys untouched and preserves readable settings', () => {
    localStorage.setItem('phostrack_primary_metric', 'protein');
    const get = localStorage.getItem.bind(localStorage);
    vi.spyOn(localStorage, 'getItem').mockImplementation(function (key) {
      if (key === 'phostrack_metric_limits') throw new DOMException('denied', 'SecurityError');
      return get(key);
    });
    const write = vi.spyOn(localStorage, 'setItem');
    const { result } = renderHook(() => useSettings());
    expect(result.current.primaryMetric).toBe('protein');
    expect(result.current.settingsError).toBeTruthy();
    act(() => result.current.setMetricLimits({ phosphorus: 500 }));
    expect(write).not.toHaveBeenCalledWith('phostrack_metric_limits', expect.anything());
  });

  it('keeps changes in memory when writes fail', () => {
    const { result } = renderHook(() => useSettings());
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    act(() => { result.current.setPrimaryMetric('protein'); result.current.setModelProvider('gemini'); result.current.setMetricLimits({ protein: 75 }); });
    expect(result.current.primaryMetric).toBe('protein');
    expect(result.current.modelProvider).toBe('gemini');
    expect(result.current.metricLimits).toEqual({ protein: 75 });
    expect(result.current.settingsError).toBeTruthy();
  });
});
