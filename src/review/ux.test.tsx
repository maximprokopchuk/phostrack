import { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { SettingsModal } from '../components/SettingsModal';
import { RecommendationsModal } from '../components/RecommendationsModal';
import { DialysisTracker } from '../components/DialysisTracker';

describe('dialog accessibility', () => {
  it('labels settings fields and confines focus until Escape restores it', () => {
    function Wrapper() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Настройки открыть</button><SettingsModal isOpen={open} onClose={() => setOpen(false)} metricLimits={{}} setMetricLimits={vi.fn()} primaryMetric="phosphorus" setPrimaryMetric={vi.fn()} modelProvider="llama" setModelProvider={vi.fn()} /></>;
    }
    render(<Wrapper />);
    const opener = screen.getByText('Настройки открыть'); opener.focus(); fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Настройки' });
    expect(within(dialog).getByRole('spinbutton', { name: /Фосфор/ })).toBeTruthy();
    const done = within(dialog).getByRole('button', { name: 'Готово' }); done.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(opener);
  });
  it('exposes recommendation section state and closes on Escape', () => {
    const close = vi.fn(); render(<RecommendationsModal onClose={close} />);
    const dialog = screen.getByRole('dialog', { name: 'Рекомендации по питанию' });
    expect(within(dialog).getByRole('button', { name: 'Закрыть рекомендации' })).toBeTruthy();
    const section = within(dialog).getByRole('button', { name: /Фосфор/ });
    expect(section.getAttribute('aria-expanded')).toBe('false'); fireEvent.click(section);
    expect(section.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' }); expect(close).toHaveBeenCalled();
  });
  it('labels exchange dialog and returns focus on Escape', () => {
    localStorage.clear(); render(<DialysisTracker dayStart={Date.now()} />);
    const opener = screen.getByRole('button', { name: 'Добавить обмен' }); opener.focus(); fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Новый обмен' });
    expect(within(dialog).getByRole('spinbutton', { name: 'Влито, мл' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(document.activeElement).toBe(opener);
  });
});
