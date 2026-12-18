import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HistoryView } from './HistoryView';
import type { DayRecord } from '../types';

describe('HistoryView', () => {
  it('shows all partial readings without displaying absent values as zero', () => {
    const vitals = [
      { id: 'weight', date: '2026-12-18', timestamp: +new Date(2026, 11, 18, 8), weight: 72.3, systolic: 0, diastolic: 0, temperature: 0 },
      { id: 'pressure', date: '2026-12-18', timestamp: +new Date(2026, 11, 18, 10), weight: 0, systolic: 122, diastolic: 78, temperature: 0 },
    ];
    const record: DayRecord = { id: 'day', dayStart: +new Date(2026, 11, 18), dayEnd: +new Date(2026, 11, 18, 12), logs: [], exchanges: [], vitals: vitals[1], vitalsHistory: vitals, totalUF: 0, totalCalories: 0, totalPhosphateMg: 0 };
    render(<HistoryView dayHistory={[record]} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByText('Вес: 72.3 кг')).toBeInTheDocument();
    expect(screen.getByText('Давление: 122/78 мм рт. ст.')).toBeInTheDocument();
    expect(screen.queryByText(/0\/0/)).not.toBeInTheDocument();
  });
});
