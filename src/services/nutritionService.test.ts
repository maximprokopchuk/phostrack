import { afterEach, describe, expect, it, vi } from 'vitest';

const estimate = { foodName: 'Рис', phosphateMg: 100, calories: 200, proteinG: 4, fatG: 1, carbsG: 40, potassiumMg: 50, magnesiumMg: 20, sodiumMg: 1, confidence: 'medium', explanation: 'Оценка' };

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

async function service(data: object) {
  vi.stubEnv('VITE_OPENROUTER_API_KEY', 'test-key');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(data) } }] }) }));
  return import('./nutritionService');
}

describe('nutrition response validation', () => {
  it('accepts finite nutrient values and preserves zero', async () => {
    const api = await service({ ...estimate, sodiumMg: 0 });
    await expect(api.estimatePhosphate('Рис')).resolves.toMatchObject({ foodName: 'Рис', sodiumMg: 0 });
  });

  it.each([{ calories: -1 }, { phosphateMg: null }, { foodName: '   ' }])('rejects invalid AI output %j', async invalid => {
    const api = await service({ ...estimate, ...invalid });
    await expect(api.estimatePhosphate('Рис')).rejects.toThrow();
  });
});
