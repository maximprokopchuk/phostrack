import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FoodLogger } from './FoodLogger';
import { estimatePhosphateFromImage } from '../services/nutritionService';

vi.mock('../services/nutritionService', () => ({
  estimatePhosphate: vi.fn(),
  estimatePhosphateFromImage: vi.fn(),
  supportsVision: vi.fn(() => true),
}));

describe('FoodLogger', () => {
  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the original image MIME type and allows selecting the same file again', async () => {
    const { container } = render(<FoodLogger primaryMetric="calories" onAdd={vi.fn()} />);
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    const file = new File(['food'], 'meal.png', { type: 'image/png' });

    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(estimatePhosphateFromImage).toHaveBeenCalledWith('Zm9vZA==', 'image/png', 'llama');
      expect(screen.getByTitle('Сфотографировать еду')).toBeEnabled();
    });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(estimatePhosphateFromImage).toHaveBeenCalledTimes(2));
  });

  it('reports read failures and enables the camera again', async () => {
    class FailedReader {
      onerror: (() => void) | null = null;
      readAsDataURL() {
        this.onerror?.();
      }
    }
    vi.stubGlobal('FileReader', FailedReader);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<FoodLogger primaryMetric="calories" onAdd={vi.fn()} />);
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    fireEvent.change(input, { target: { files: [new File(['food'], 'meal.png')] } });

    expect(await screen.findByText('Ошибка при чтении файла.')).toBeInTheDocument();
    expect(screen.getByTitle('Сфотографировать еду')).toBeEnabled();
    expect(estimatePhosphateFromImage).not.toHaveBeenCalled();
  });
});
