import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createElement, StrictMode } from 'react';
import { STORAGE_KEYS } from '../constants';
import { useDayStore } from './useDayStore';
import { PhosphateEstimate } from '../types';

const mockEstimate: PhosphateEstimate = {
  foodName: 'Куриная грудка',
  phosphateMg: 200,
  calories: 165,
  proteinG: 31,
  fatG: 3.6,
  carbsG: 0,
  potassiumMg: 256,
  magnesiumMg: 29,
  sodiumMg: 74,
  confidence: 'high',
  explanation: 'test',
};

describe('useDayStore', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('starts with empty logs', () => {
    const { result } = renderHook(() => useDayStore({}));
    expect(result.current.logs).toHaveLength(0);
  });

  it('addFood adds an item to logs', () => {
    const { result } = renderHook(() => useDayStore({}));
    act(() => {
      result.current.addFood(mockEstimate);
    });
    expect(result.current.logs).toHaveLength(1);
    expect(result.current.logs[0].name).toBe('Куриная грудка');
    expect(result.current.logs[0].phosphateMg).toBe(200);
  });

  it('deleteFood removes item by id', () => {
    const { result } = renderHook(() => useDayStore({}));
    act(() => { result.current.addFood(mockEstimate); });
    const id = result.current.logs[0].id;
    act(() => { result.current.deleteFood(id); });
    expect(result.current.logs).toHaveLength(0);
  });

  it('stats.totalMg sums phosphorus', () => {
    const { result } = renderHook(() => useDayStore({}));
    act(() => { result.current.addFood(mockEstimate); });
    act(() => { result.current.addFood({ ...mockEstimate, phosphateMg: 100 }); });
    expect(result.current.stats.totalMg).toBe(300);
  });

  it('stats.totalCalories sums calories', () => {
    const { result } = renderHook(() => useDayStore({}));
    act(() => { result.current.addFood(mockEstimate); });
    expect(result.current.stats.totalCalories).toBe(165);
  });

  it('stats uses metricLimits for limitMg', () => {
    const { result } = renderHook(() => useDayStore({ phosphorus: 600 }));
    expect(result.current.stats.limitMg).toBe(600);
  });

  it('restores persisted food across a remount in StrictMode', () => {
    const first = renderHook(() => useDayStore({}));
    act(() => { first.result.current.addFood(mockEstimate); });
    first.unmount();

    const { result } = renderHook(() => useDayStore({}), {
      wrapper: ({ children }) => createElement(StrictMode, null, children),
    });
    expect(result.current.logs).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.LOGS)!)).toHaveLength(1);
  });

  it('archives same-millisecond food and exchanges exactly once', () => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    localStorage.setItem(STORAGE_KEYS.EXCHANGES, JSON.stringify([{ timestamp: now, uf: 300 }]));
    const { result } = renderHook(() => useDayStore({}));
    act(() => {
      result.current.addFood(mockEstimate);
      result.current.closeDay();
      result.current.addFood({ ...mockEstimate, phosphateMg: 100 });
      result.current.closeDay();
    });
    const [second, first] = result.current.dayHistory;
    expect(first).toMatchObject({ dayEnd: now, totalPhosphateMg: 200, totalUF: 300 });
    expect(second).toMatchObject({ dayStart: now + 1, totalPhosphateMg: 100, totalUF: 0 });
  });

  it('archives all vitals in the active interval and includes legacy vitals only once', () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    localStorage.setItem(STORAGE_KEYS.DAY_START, String(now - 1000));
    localStorage.setItem(STORAGE_KEYS.VITALS, JSON.stringify([
      { id: 'later', timestamp: now + 2, date: '2026-12-18' },
      { id: 'latest', timestamp: now, date: '2026-12-18' },
      { id: 'earlier', timestamp: now - 1001, date: '2026-12-18' },
      { id: 'first', timestamp: now - 500, date: '2026-12-18' },
      { id: 'legacy', date: '2026-12-18' },
    ]));
    const { result } = renderHook(() => useDayStore({}));
    act(() => { result.current.closeDay(); });
    const first = result.current.dayHistory[0];
    expect(first.vitalsHistory?.map(vital => vital.id)).toEqual(['legacy', 'first', 'latest']);
    expect(first.vitals?.id).toBe('latest');

    act(() => { result.current.closeDay(); });
    expect(result.current.dayHistory[0].vitalsHistory).toEqual([]);
  });

  it.each([
    [STORAGE_KEYS.LOGS, '{'],
    [STORAGE_KEYS.DAY_HISTORY, '[null]'],
    [STORAGE_KEYS.EXCHANGES, '{"invalid":true}'],
    [STORAGE_KEYS.VITALS, '[{}]'],
  ])('preserves corrupted storage for %s and blocks mutations', (key, corrupted) => {
    localStorage.setItem(key, corrupted);
    const { result } = renderHook(() => useDayStore({}));
    const dayStart = result.current.dayStart;
    expect(result.current.storageError).toBeTruthy();

    act(() => {
      expect(result.current.closeDay()).toBe(false);
      expect(result.current.addFood(mockEstimate)).toBe(false);
      expect(result.current.deleteFood('id')).toBe(false);
    });

    expect(result.current.dayStart).toBe(dayStart);
    expect(result.current.dayHistory).toEqual([]);
    expect(localStorage.getItem(key)).toBe(corrupted);
    expect(localStorage.getItem(STORAGE_KEYS.DAY_START)).toBeNull();

    localStorage.removeItem(key);
    act(() => { expect(result.current.addFood(mockEstimate)).toBe(true); });
    expect(result.current.storageError).toBeNull();
    expect(result.current.logs).toHaveLength(1);
  });

  it('preserves the current day when writing the new day fails', () => {
    const { result } = renderHook(() => useDayStore({}));
    act(() => { result.current.addFood(mockEstimate); });
    const dayStart = result.current.dayStart;
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === STORAGE_KEYS.DAY_START) throw new Error('Storage unavailable');
      setItem(key, value);
    });

    act(() => { expect(result.current.closeDay()).toBe(false); });

    expect(result.current.storageError).toBeTruthy();
    expect(result.current.dayStart).toBe(dayStart);
    expect(result.current.logs).toHaveLength(1);
    expect(localStorage.getItem(STORAGE_KEYS.DAY_HISTORY)).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.LOGS)!)).toHaveLength(1);
  });

  it('reports read failures without crashing', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    const { result } = renderHook(() => useDayStore({}));
    expect(result.current.storageError).toBeTruthy();
    act(() => { expect(result.current.closeDay()).toBe(false); });
  });

  it('uses the new day boundary when another tab closes the day before food is added', () => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    localStorage.setItem(STORAGE_KEYS.EXCHANGES, JSON.stringify([{ timestamp: now, uf: 300 }]));
    const otherTab = renderHook(() => useDayStore({}));
    const { result } = renderHook(() => useDayStore({}));
    act(() => { otherTab.result.current.closeDay(); });

    act(() => { result.current.addFood(mockEstimate); });
    expect(result.current.dayStart).toBe(now + 1);
    expect(result.current.logs[0].timestamp).toBe(now + 1);
    expect(localStorage.getItem(STORAGE_KEYS.DAY_START)).toBe(String(now + 1));

    act(() => { result.current.closeDay(); });
    expect(result.current.dayHistory.map(day => day.totalUF)).toEqual([0, 300]);
  });

  it('uses the new day boundary when closing from a stale tab', () => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    localStorage.setItem(STORAGE_KEYS.EXCHANGES, JSON.stringify([{ timestamp: now, uf: 300 }]));
    const otherTab = renderHook(() => useDayStore({}));
    const { result } = renderHook(() => useDayStore({}));
    act(() => { otherTab.result.current.closeDay(); });

    act(() => { result.current.closeDay(); });
    expect(result.current.dayHistory.map(day => day.totalUF)).toEqual([0, 300]);
    expect(result.current.dayHistory[0].dayStart).toBe(now + 1);
  });

  it('closeDay clears logs', () => {
    const { result } = renderHook(() => useDayStore({}));
    act(() => { result.current.addFood(mockEstimate); });
    expect(result.current.logs).toHaveLength(1);
    act(() => { result.current.closeDay(); });
    expect(result.current.logs).toHaveLength(0);
  });
});
