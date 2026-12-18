import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { DiaryExport } from './DiaryExport';

const downloadDiaryPdf = vi.fn().mockResolvedValue(undefined);
vi.mock('../diaryPdf', () => ({ downloadDiaryPdf }));

describe('DiaryExport', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
    downloadDiaryPdf.mockClear();
  });

  it('defaults to the current calendar month', () => {
    render(<DiaryExport history={[]} onClose={vi.fn()} />);
    expect(screen.getByLabelText('Начало периода')).toHaveValue(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
    expect(screen.getByLabelText('Конец периода')).toHaveValue(format(endOfMonth(new Date()), 'yyyy-MM-dd'));
  });

  it('does not replace unreadable history with averages', () => {
    localStorage.setItem('phostrack_day_history', '{broken');
    render(<DiaryExport history={[]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Подготовить предпросмотр' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Экспорт остановлен');
    expect(screen.queryByRole('button', { name: 'Скачать PDF' })).not.toBeInTheDocument();
    expect(localStorage.getItem('phostrack_day_history')).toBe('{broken');
  });

  it('prepares averages, permits edits, blocks stale downloads and rebuilds the draft', async () => {
    render(<DiaryExport history={[]} onClose={vi.fn()} />);
    const today = format(new Date(), 'yyyy-MM-dd');
    fireEvent.change(screen.getByLabelText('Начало периода'), { target: { value: today } });
    fireEvent.change(screen.getByLabelText('Конец периода'), { target: { value: today } });
    fireEvent.click(screen.getByLabelText('Заполнить заданными средними'));
    fireEvent.change(screen.getByLabelText('Средняя УФ за обмен, мл'), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подготовить предпросмотр' }));
    const uf = screen.getAllByLabelText('УФ, мл')[0];
    expect(uf).toHaveValue(200);
    fireEvent.change(uf, { target: { value: '300' } });
    expect(screen.getAllByText('Правка †').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Скачать PDF' }));
    await waitFor(() => expect(downloadDiaryPdf).toHaveBeenCalledOnce());
    expect(downloadDiaryPdf.mock.calls[0][0][0].exchanges[0].uf).toMatchObject({ value: '300', source: 'manual' });
    fireEvent.change(screen.getByLabelText('Средняя УФ за обмен, мл'), { target: { value: '250' } });
    expect(screen.getByRole('button', { name: 'Скачать PDF' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Пересобрать предпросмотр/ }));
    expect(screen.getAllByLabelText('УФ, мл')[0]).toHaveValue(250);
  });
});
