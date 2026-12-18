import { createElement } from 'react';
import { format } from 'date-fns';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../constants';
import { useDayStore } from '../hooks/useDayStore';
import { DialysisTracker } from '../components/DialysisTracker';
import { DiaryExport } from '../components/DiaryExport';
import { buildDiary, createDiarySettings } from '../diary';
import { diaryTableRows, downloadDiaryPdf, validateDiaryDraft } from '../diaryPdf';

vi.mock('../diaryPdf', async importOriginal => ({
  ...await importOriginal<typeof import('../diaryPdf')>(),
  downloadDiaryPdf: vi.fn(),
}));

it('preserves unarchived logs across midnight when the day boundary is missing', () => {
  const log = { id: 'yesterday', name: 'Рис', timestamp: Date.now() - 86400000, phosphateMg: 90 };
  localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify([log]));
  const { result } = renderHook(() => useDayStore({}));
  act(() => { result.current.closeDay(); });
  const live = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOGS)!);
  expect([...live, ...result.current.dayHistory.flatMap(day => day.logs)]).toContainEqual(expect.objectContaining({ id: log.id }));
});

it('updates the active interval and history after a different tab closes the day', () => {
  const one = renderHook(() => useDayStore({}));
  const two = renderHook(() => useDayStore({}));
  act(() => { one.result.current.closeDay(); });
  act(() => {
    for (const key of [STORAGE_KEYS.DAY_HISTORY, STORAGE_KEYS.LOGS, STORAGE_KEYS.DAY_START]) {
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
    }
  });
  expect(two.result.current.dayStart).toBe(one.result.current.dayStart);
  expect(two.result.current.dayHistory).toEqual(one.result.current.dayHistory);
});

it('keeps the estimate marker when a user clears and retypes calculated UF', async () => {
  render(createElement(DiaryExport, { history: [], onClose: vi.fn() }));
  fireEvent.click(screen.getByLabelText('Заполнять пропуски по настройкам'));
  fireEvent.change(screen.getByLabelText('УФ за обмен по умолчанию, мл'), { target: { value: '100' } });
  fireEvent.click(screen.getByText('Подготовить предпросмотр'));
  const uf = screen.getAllByLabelText('УФ, мл')[0];
  fireEvent.change(uf, { target: { value: '' } });
  fireEvent.change(uf, { target: { value: '230' } });
  fireEvent.click(screen.getByText('Скачать PDF'));
  await waitFor(() => expect(downloadDiaryPdf).toHaveBeenCalledOnce());
  const days = vi.mocked(downloadDiaryPdf).mock.calls[0][0];
  expect(diaryTableRows(days)[0]).toContain('230*');
});

it('rejects a pressure pair after one calculated value is cleared', () => {
  expect(validateDiaryDraft([{
    date: '2026-12-18', exchanges: [], measurements: [{
      id: 'reading', time: { value: '', source: 'empty' },
      systolic: { value: '', source: 'empty' }, diastolic: { value: '80', source: 'average' },
      weight: { value: '', source: 'empty' }, temperature: { value: '', source: 'empty' },
    }],
  }])).toBeTruthy();
});

it('preserves both accepted exchanges without ids when merging live and archived data', () => {
  const timestamp = new Date(2026, 11, 18, 8).getTime();
  const raw = JSON.stringify([{ timestamp, uf: 100 }, { timestamp: timestamp + 3600000, uf: 200 }]);
  localStorage.setItem(STORAGE_KEYS.DAY_START, String(timestamp));
  localStorage.setItem(STORAGE_KEYS.EXCHANGES, raw);
  const { result } = renderHook(() => useDayStore({}));
  const clock = vi.spyOn(Date, 'now').mockReturnValue(timestamp + 7200000);
  try {
    act(() => { result.current.closeDay(); });
  } finally {
    clock.mockRestore();
  }
  const history = result.current.dayHistory;
  expect(history[0].totalUF).toBe(300);
  const settings = { ...createDiarySettings(), startDate: '2026-12-18', endDate: '2026-12-18' };
  const [day] = buildDiary(settings, history, JSON.parse(raw), []);
  expect(day.exchanges.map(row => row.uf.value).filter(Boolean)).toEqual(['100', '200']);
});

it.each([STORAGE_KEYS.DAY_HISTORY, STORAGE_KEYS.EXCHANGES, STORAGE_KEYS.VITALS])('rejects a null row in %s without crashing the tracker', key => {
  localStorage.setItem(key, '[null]');
  render(createElement(DialysisTracker, { dayStart: Date.now() - 1000 }));
  expect(screen.getByRole('alert')).toHaveTextContent('Не удалось прочитать');
  expect(screen.getByLabelText('Вес, кг')).toBeDisabled();
  expect(localStorage.getItem(key)).toBe('[null]');
});

it('deletes only one of two identical legacy exchanges', () => {
  const exchange = { timestamp: Date.now(), uf: 200 };
  localStorage.setItem(STORAGE_KEYS.EXCHANGES, JSON.stringify([exchange, exchange]));
  render(createElement(DialysisTracker, { dayStart: exchange.timestamp - 1 }));
  fireEvent.click(screen.getAllByRole('button', { name: /Удалить обмен/ })[0]);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.EXCHANGES)!)).toEqual([expect.objectContaining(exchange)]);
});

it('recovers a broken start from unarchived data without replaying the previous interval', () => {
  const now = Date.now();
  const old = { id: 'old', name: 'Рис', timestamp: now - 4 * 86400000, phosphateMg: 90 };
  const current = { ...old, id: 'current', timestamp: now - 2 * 86400000 };
  const history = [{ id: 'closed', dayStart: old.timestamp - 1, dayEnd: old.timestamp, logs: [old], exchanges: [], vitals: null }];
  localStorage.setItem(STORAGE_KEYS.DAY_HISTORY, JSON.stringify(history));
  localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify([old, current]));
  localStorage.setItem(STORAGE_KEYS.DAY_START, 'invalid');
  const { result } = renderHook(() => useDayStore({}));
  expect(result.current.logs).toEqual([current]);
  expect(result.current.dayStart).toBeLessThanOrEqual(current.timestamp);
  expect(result.current.dayStart).toBeGreaterThan(old.timestamp);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.LOGS)!)).toEqual([old, current]);
  act(() => { result.current.closeDay(); });
  expect(result.current.dayHistory.flatMap(day => day.logs)).toEqual([current, old]);
});

it('removes archived legacy measurements when the current tab closes its day', () => {
  const vital = { id: 'legacy', date: format(new Date(), 'yyyy-MM-dd'), weight: 72 };
  localStorage.setItem(STORAGE_KEYS.VITALS, JSON.stringify([vital]));
  const { result } = renderHook(() => useDayStore({}));
  const tracker = () => createElement(DialysisTracker, { dayStart: result.current.dayStart });
  const view = render(tracker());
  expect(screen.getByText(/Вес 72 кг/)).toBeInTheDocument();
  act(() => { result.current.closeDay(); });
  expect(result.current.dayHistory[0].vitalsHistory).toEqual([vital]);
  view.rerender(tracker());
  expect(screen.queryByText(/Вес 72 кг/)).not.toBeInTheDocument();
  expect(screen.getByText('Измерений пока нет.')).toBeInTheDocument();
});

it('blocks downloads of an older draft after a rebuild encounters invalid vitals', () => {
  render(createElement(DiaryExport, { history: [], onClose: vi.fn() }));
  fireEvent.click(screen.getByText('Подготовить предпросмотр'));
  expect(screen.getByText('Скачать PDF')).toBeEnabled();
  localStorage.setItem(STORAGE_KEYS.VITALS, '[null]');
  fireEvent.click(screen.getByText(/Пересобрать предпросмотр/));
  expect(screen.getByRole('alert')).toHaveTextContent('Экспорт остановлен');
  const button = screen.queryByText('Скачать PDF');
  if (button) expect(button).toBeDisabled();
  expect(localStorage.getItem(STORAGE_KEYS.VITALS)).toBe('[null]');
});

it('does not rearchive exchanges or measurements if closing stopped before writing dayStart', () => {
  const timestamp = Date.now() - 1000;
  const vital = { id: 'v', timestamp, date: format(timestamp, 'yyyy-MM-dd'), weight: 72 };
  localStorage.setItem(STORAGE_KEYS.DAY_START, String(timestamp));
  localStorage.setItem(STORAGE_KEYS.EXCHANGES, JSON.stringify([{ id: 'e', timestamp, uf: 200 }]));
  localStorage.setItem(STORAGE_KEYS.VITALS, JSON.stringify([vital]));
  const first = renderHook(() => useDayStore({}));
  act(() => { first.result.current.closeDay(); });
  const boundary = first.result.current.dayStart;
  first.unmount();
  localStorage.setItem(STORAGE_KEYS.DAY_START, String(timestamp));
  const { result } = renderHook(() => useDayStore({}));
  expect(result.current.dayStart).toBe(boundary);
  expect(localStorage.getItem(STORAGE_KEYS.DAY_START)).toBe(String(boundary));
  act(() => { result.current.closeDay(); });
  expect(result.current.dayHistory.map(day => day.totalUF)).toEqual([0, 200]);
  expect(result.current.dayHistory.flatMap(day => day.vitalsHistory)).toEqual([vital]);
});

it('blocks closure and deletion when two exchanges have the same explicit id', () => {
  const timestamp = Date.now();
  const raw = JSON.stringify([{ id: 'same', timestamp, uf: 200 }, { id: 'same', timestamp: timestamp - 1, uf: 100 }]);
  localStorage.setItem(STORAGE_KEYS.EXCHANGES, raw);
  const { result } = renderHook(() => useDayStore({}));
  expect(result.current.storageError).toBeTruthy();
  act(() => { expect(result.current.closeDay()).toBe(false); });
  render(createElement(DialysisTracker, { dayStart: timestamp - 1000 }));
  expect(screen.getByRole('alert')).toHaveTextContent('Не удалось прочитать');
  expect(screen.getByLabelText('Вес, кг')).toBeDisabled();
  expect(screen.queryByRole('button', { name: /Удалить обмен/ })).not.toBeInTheDocument();
  expect(localStorage.getItem(STORAGE_KEYS.EXCHANGES)).toBe(raw);
  expect(localStorage.getItem(STORAGE_KEYS.DAY_HISTORY)).toBeNull();
});
