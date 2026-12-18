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

  it('names the invalid field, marks it, and offers focus to correct it', () => {
    render(<DiaryExport history={[]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('Заполнять пропуски по настройкам'));
    const temperature = screen.getByLabelText('Температура тела, °C');
    fireEvent.change(temperature, { target: { value: '34' } });
    expect(temperature).toHaveAttribute('aria-invalid', 'true');
    expect(temperature).toHaveAccessibleDescription('Температура тела: 34 °C. Допустимо в форме: 35–42 °C.');
    expect(screen.getByRole('alert')).toHaveTextContent('Температура тела: 34 °C');
    expect(screen.getByRole('button', { name: 'Подготовить предпросмотр' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Показать поле' }));
    expect(temperature).toHaveFocus();
    fireEvent.change(temperature, { target: { value: '36.6' } });
    expect(temperature).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Подготовить предпросмотр' })).toBeEnabled();
  });

  it('does not block the preview for a default replaced by a range', () => {
    render(<DiaryExport history={[]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('Заполнять пропуски по настройкам'));
    const temperature = screen.getByLabelText('Температура тела, °C');
    fireEvent.change(temperature, { target: { value: '34' } });
    fireEvent.click(screen.getByLabelText('Варьировать заполнение в заданных пределах'));
    fireEvent.change(screen.getByLabelText('Температура: от, °C'), { target: { value: '36.3' } });
    fireEvent.change(screen.getByLabelText('Температура: до, °C'), { target: { value: '36.8' } });
    expect(temperature).toBeDisabled();
    expect(temperature).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByRole('button', { name: 'Подготовить предпросмотр' })).toBeEnabled();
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
    fireEvent.click(screen.getByLabelText('Заполнять пропуски по настройкам'));
    fireEvent.change(screen.getByLabelText('УФ за обмен по умолчанию, мл'), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подготовить предпросмотр' }));
    const uf = screen.getAllByLabelText('УФ, мл')[0];
    expect(uf).toHaveValue(200);
    fireEvent.change(uf, { target: { value: '300' } });
    expect(screen.getAllByText(/изменено вручную/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Скачать PDF' }));
    await waitFor(() => expect(downloadDiaryPdf).toHaveBeenCalledOnce());
    expect(downloadDiaryPdf.mock.calls[0][0][0].exchanges[0].uf).toMatchObject({ value: '300', source: 'manual', estimated: true });
    fireEvent.change(screen.getByLabelText('УФ за обмен по умолчанию, мл'), { target: { value: '250' } });
    expect(screen.getByRole('button', { name: 'Скачать PDF' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Пересобрать предпросмотр/ }));
    expect(screen.getAllByLabelText('УФ, мл')[0]).toHaveValue(250);
  });

  it('validates per-exchange bounds and exposes weight trend and independent measurement counts', () => {
    render(<DiaryExport history={[]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('Заполнять пропуски по настройкам'));
    fireEvent.click(screen.getByLabelText('Варьировать заполнение в заданных пределах'));
    expect(screen.getByLabelText('УФ обмена 4: до, мл')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('УФ обмена 1: от, мл'), { target: { value: '300' } });
    fireEvent.change(screen.getByLabelText('УФ обмена 1: до, мл'), { target: { value: '100' } });
    expect(screen.getByRole('button', { name: 'Подготовить предпросмотр' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('УФ обмена 1: до, мл'), { target: { value: '400' } });
    fireEvent.change(screen.getByLabelText('Вес в начале периода, кг'), { target: { value: '70' } });
    fireEvent.change(screen.getByLabelText('Вес в конце периода, кг'), { target: { value: '68' } });
    fireEvent.change(screen.getByLabelText('Колебания веса, ±кг'), { target: { value: '0.5' } });
    fireEvent.change(screen.getByLabelText('Измерений давления в день'), { target: { value: '2' } });
    expect(screen.getByLabelText('Взвешиваний в день')).toHaveValue(1);
    expect(screen.getByLabelText('Измерений температуры в день')).toHaveValue(1);
    expect(screen.getByRole('button', { name: 'Подготовить предпросмотр' })).toBeEnabled();
  });

  it('requires rebuilding after choosing different calculated values and preserves recorded values', async () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    localStorage.setItem('phostrack_exchanges', JSON.stringify([{ id: 'real', timestamp: Date.now(), fillVolume: 2000, drainVolume: 2100, uf: 100, solutionType: '1.5%' }]));
    render(<DiaryExport history={[]} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Начало периода'), { target: { value: today } });
    fireEvent.change(screen.getByLabelText('Конец периода'), { target: { value: today } });
    fireEvent.click(screen.getByLabelText('Заполнять пропуски по настройкам'));
    fireEvent.click(screen.getByLabelText('Варьировать заполнение в заданных пределах'));
    fireEvent.change(screen.getByLabelText('УФ обмена 1: от, мл'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('УФ обмена 1: до, мл'), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подготовить предпросмотр' }));
    fireEvent.click(screen.getByRole('button', { name: 'Подобрать другие значения' }));
    expect(screen.getByRole('button', { name: 'Скачать PDF' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Пересобрать предпросмотр/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Скачать PDF' }));
    await waitFor(() => expect(downloadDiaryPdf).toHaveBeenCalledOnce());
    const real = downloadDiaryPdf.mock.calls[0][0][0].exchanges.find((row: { id: string }) => row.id === 'real');
    expect(real.uf).toMatchObject({ value: '100', source: 'recorded' });
  });
});
