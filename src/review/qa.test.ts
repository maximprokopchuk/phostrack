import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, type ComponentProps, type PropsWithChildren } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { buildDiary, createDiarySettings } from '../diary';
import { validateDiaryDraft } from '../diaryPdf';
import { DialysisTracker } from '../components/DialysisTracker';
import { STORAGE_KEYS } from '../constants';
import { FoodLogger } from '../components/FoodLogger';
import { estimatePhosphate } from '../services/nutritionService';
import type { PhosphateEstimate } from '../types';

vi.mock('motion/react', () => ({
  AnimatePresence: ({ children }: PropsWithChildren) => children,
  motion: {
    div: ({ children, className }: ComponentProps<'div'>) =>
      createElement('div', { className }, children),
  },
}));

vi.mock('../services/nutritionService', () => ({
  estimatePhosphate: vi.fn(),
  estimatePhosphateFromImage: vi.fn(),
  supportsVision: () => true,
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it.each([
  ['temperature', '34'],
  ['weight', '15'],
] as const)('rejects out-of-range manual PDF %s', (metric, value) => {
  const now = new Date(2026, 11, 18, 12);
  const settings = { ...createDiarySettings(now), startDate: '2026-12-18', endDate: '2026-12-18' };
  const draft = buildDiary(settings, [], [], [], now);
  draft[0].measurements[0][metric] = { source: 'manual', value };
  expect(validateDiaryDraft(draft)).toBeTruthy();
});

it('keeps the submitted food description tied to a pending estimate', async () => {
  const estimate: PhosphateEstimate = {
    foodName: 'Рис', phosphateMg: 100, calories: 200, proteinG: 4, fatG: 1,
    carbsG: 40, potassiumMg: 50, magnesiumMg: 20, sodiumMg: 1,
    confidence: 'medium', explanation: 'Оценка',
  };
  let resolveEstimate!: (value: PhosphateEstimate) => void;
  vi.mocked(estimatePhosphate).mockReturnValue(new Promise(resolve => { resolveEstimate = resolve; }));
  render(createElement(FoodLogger, { primaryMetric: 'phosphorus', onAdd: vi.fn() }));
  const description = screen.getByPlaceholderText(/Что вы съели/);
  fireEvent.change(description, { target: { value: 'Рис' } });
  fireEvent.click(screen.getByRole('button', { name: 'Оценить' }));
  if (!(description as HTMLInputElement).disabled) {
    fireEvent.change(description, { target: { value: 'Суп' } });
  }
  await act(async () => { resolveEstimate(estimate); });
  expect(description).toBeEnabled();
  if ((description as HTMLInputElement).value === 'Суп') {
    expect(screen.queryByRole('heading', { name: 'Рис' })).not.toBeInTheDocument();
  } else {
    expect(description).toHaveValue('Рис');
    expect(screen.getByRole('heading', { name: 'Рис' })).toBeVisible();
  }
});

it('keeps the dialysis view usable when storage contains a malformed record', () => {
  localStorage.setItem(STORAGE_KEYS.VITALS, '[null]');
  render(createElement(DialysisTracker, { dayStart: Date.now() }));
  expect(screen.getByLabelText('Вес, кг', { exact: true })).toBeVisible();
  expect(localStorage.getItem(STORAGE_KEYS.VITALS)).toBe('[null]');
});

it.each(['Ошибка сети', 'API ключ не найден'])('preserves the query after a nutrition error: %s', async message => {
  vi.mocked(estimatePhosphate).mockRejectedValueOnce(new Error(message));
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const onAdd = vi.fn();
    render(createElement(FoodLogger, { primaryMetric: 'phosphorus', onAdd }));
    const description = screen.getByPlaceholderText(/Что вы съели/);
    const submit = screen.getByRole('button', { name: 'Оценить' });
    fireEvent.change(description, { target: { value: 'Суп' } });
    fireEvent.click(submit);
    await screen.findByText(message);
    expect(description).toHaveValue('Суп');
    expect(submit).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Добавить в журнал' })).not.toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
  } finally {
    consoleError.mockRestore();
  }
});
