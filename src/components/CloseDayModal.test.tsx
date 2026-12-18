import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CloseDayModal } from './CloseDayModal';
import { AppHeader } from './AppHeader';
import { BottomNav } from './BottomNav';

describe('navigation and close day dialog', () => {
  it('names icon controls and identifies the current section', () => {
    render(<><AppHeader onSettings={vi.fn()} onCloseDay={vi.fn()} onRecommendations={vi.fn()} /><BottomNav activeTab="dialysis" onTabChange={vi.fn()} /></>);
    expect(screen.getByRole('button', { name: 'Настройки' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Диализ' })).toHaveAttribute('aria-current', 'page');
  });

  it('focuses cancel, keeps keyboard focus inside, and restores focus on close', () => {
    const onClose = vi.fn();
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    const { rerender } = render(<CloseDayModal isOpen onClose={onClose} onConfirm={vi.fn()} />);
    const cancel = screen.getByRole('button', { name: 'Отмена' });
    const confirm = screen.getByRole('button', { name: 'Завершить день' });
    expect(screen.getByRole('dialog', { name: 'Завершить день?' })).toBeInTheDocument();
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    rerender(<CloseDayModal isOpen={false} onClose={onClose} onConfirm={vi.fn()} />);
    expect(trigger).toHaveFocus();
    trigger.remove();
  });
});
