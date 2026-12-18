import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { DialysisTracker } from './DialysisTracker';

describe('DialysisTracker', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), clear: () => data.clear() });
  });

  it('preserves stored exchanges during StrictMode mount', () => {
    const exchanges = [{ id: 'existing', timestamp: Date.now(), fillVolume: 2000, drainVolume: 2200, uf: 200, solutionType: '1.5%' }];
    localStorage.setItem('phostrack_exchanges', JSON.stringify(exchanges));
    render(<StrictMode><DialysisTracker dayStart={Date.now() - 1000} /></StrictMode>);
    expect(JSON.parse(localStorage.getItem('phostrack_exchanges')!)).toEqual(exchanges);
  });

  it('preserves corrupt storage and disables changes', () => {
    localStorage.setItem('phostrack_vitals', '{broken');
    render(<StrictMode><DialysisTracker dayStart={Date.now() - 1000} /></StrictMode>);
    expect(screen.getByRole('alert')).toHaveTextContent('Не удалось прочитать');
    expect(localStorage.getItem('phostrack_vitals')).toBe('{broken');
    expect(screen.getByLabelText('Вес, кг')).toBeDisabled();
  });

  it('does not show archived legacy measurements after closing a day', () => {
    const now = new Date();
    const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    const vital = { id: 'legacy', date, weight: 72, systolic: 0, diastolic: 0, temperature: 0 };
    localStorage.setItem('phostrack_vitals', JSON.stringify([vital]));
    localStorage.setItem('phostrack_day_history', JSON.stringify([{ vitals: vital }]));
    render(<DialysisTracker dayStart={Date.now() - 1000} />);
    expect(screen.queryByText(/Вес 72 кг/)).not.toBeInTheDocument();
    expect(screen.getByText('Измерений пока нет.')).toBeInTheDocument();
  });

  it('does not overwrite exchanges changed by another tab when saving vitals', () => {
    render(<DialysisTracker dayStart={Date.now() - 1000} />);
    const external = [{ id: 'external', timestamp: Date.now(), fillVolume: 2000, drainVolume: 2000, uf: 0 }];
    localStorage.setItem('phostrack_exchanges', JSON.stringify(external));
    fireEvent.change(screen.getByLabelText('Вес, кг'), { target: { value: '70' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить измерение' }));
    expect(JSON.parse(localStorage.getItem('phostrack_exchanges')!)).toEqual(external);
  });

  it('keeps entered data on storage failure', () => {
    render(<DialysisTracker dayStart={Date.now() - 1000} />);
    fireEvent.change(screen.getByLabelText('Вес, кг'), { target: { value: '70' } });
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить измерение' }));
    expect(screen.getByLabelText('Вес, кг')).toHaveValue(70);
    expect(screen.getByRole('alert')).toHaveTextContent('Не удалось сохранить');
  });

  it('appends partial measurements and rejects incomplete pressure on Enter', () => {
    render(<DialysisTracker dayStart={Date.now() - 1000} />);
    fireEvent.change(screen.getByLabelText('Вес, кг'), { target: { value: '70' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить измерение' }));
    fireEvent.change(screen.getByLabelText('Систолическое давление'), { target: { value: '120' } });
    fireEvent.keyDown(screen.getByLabelText('Систолическое давление'), { key: 'Enter' });
    expect(JSON.parse(localStorage.getItem('phostrack_vitals')!)).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Диастолическое давление'), { target: { value: '80' } });
    fireEvent.keyDown(screen.getByLabelText('Диастолическое давление'), { key: 'Enter' });
    expect(JSON.parse(localStorage.getItem('phostrack_vitals')!)).toHaveLength(2);
    expect(screen.getByText(/Вес 70 кг/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Вес, кг'), { target: { value: '75' } });
    fireEvent.click(screen.getByRole('button', { name: /Сохранено|Сохранить измерение/ }));
    expect(JSON.parse(localStorage.getItem('phostrack_vitals')!)).toHaveLength(3);
    expect(screen.getByText('75')).toBeInTheDocument();
  });

  it('rejects reversed pressure and negative volumes but accepts zero UF', () => {
    render(<DialysisTracker dayStart={Date.now() - 1000} />);
    fireEvent.change(screen.getByLabelText('Систолическое давление'), { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('Диастолическое давление'), { target: { value: '100' } });
    fireEvent.keyDown(screen.getByLabelText('Диастолическое давление'), { key: 'Enter' });
    expect(localStorage.getItem('phostrack_vitals')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить обмен' }));
    fireEvent.change(screen.getByLabelText('Слито, мл'), { target: { value: '-1' } });
    expect(screen.getAllByRole('button', { name: 'Добавить обмен' })[1]).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Слито, мл'), { target: { value: '2000' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Добавить обмен' })[1]);
    expect(JSON.parse(localStorage.getItem('phostrack_exchanges')!)[0].uf).toBe(0);
  });
});
