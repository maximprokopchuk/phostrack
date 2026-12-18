// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function setup() {
  const handlers: Record<string, (event: any) => void> = {};
  const cache = { addAll: vi.fn().mockResolvedValue(undefined), put: vi.fn().mockResolvedValue(undefined), match: vi.fn().mockResolvedValue(undefined) };
  const caches = { open: vi.fn().mockResolvedValue(cache), keys: vi.fn().mockResolvedValue(['phostrack-v1', 'phostrack-v2', 'phostrack-v3', 'other-v1']), delete: vi.fn().mockResolvedValue(true) };
  const fetch = vi.fn();
  const self = { location: { origin: 'https://app.test' }, addEventListener: (type: string, handler: (event: any) => void) => { handlers[type] = handler; }, skipWaiting: vi.fn(), clients: { claim: vi.fn() } };
  runInNewContext(readFileSync('public/service-worker.js', 'utf8'), { self, caches, fetch, URL, Promise });
  return { handlers, cache, caches, fetch, self };
}

describe('service worker', () => {
  it('precaches production paths and removes only old owned caches', async () => {
    const { handlers, cache, caches, self } = setup();
    let pending!: Promise<void>;
    cache.match.mockResolvedValueOnce({ text: async () => `
      <script type="module" src="/assets/index-abcd.js"></script>
      <link rel="stylesheet" href="/assets/index-efgh.css">
      <link rel="modulepreload" href="/assets/vendor-ijkl.js">
      <link rel="stylesheet" href="https://other.test/assets/font.css">
    ` });
    handlers.install({ waitUntil: (p: Promise<void>) => { pending = p; } });
    await pending;
    expect(cache.addAll.mock.calls[0][0]).toContain('/fonts/DejaVuSans.ttf');
    expect(cache.addAll.mock.calls[0][0].some((path: string) => path.startsWith('/src/'))).toBe(false);
    expect(cache.addAll).toHaveBeenNthCalledWith(2, [
      'https://app.test/assets/index-abcd.js',
      'https://app.test/assets/index-efgh.css',
      'https://app.test/assets/vendor-ijkl.js',
    ]);
    expect(self.skipWaiting).toHaveBeenCalled();
    handlers.activate({ waitUntil: (p: Promise<void>) => { pending = p; } });
    await pending;
    expect(caches.delete.mock.calls).toEqual([['phostrack-v1'], ['phostrack-v2']]);
    expect(self.clients.claim).toHaveBeenCalled();
  });

  it('prefers network for navigation and falls back to cached index offline', async () => {
    const { handlers, cache, fetch } = setup();
    const request = { method: 'GET', url: 'https://app.test/route', mode: 'navigate' };
    const response = { ok: true, clone: () => 'copy' };
    fetch.mockResolvedValueOnce(response).mockRejectedValueOnce(new Error('offline'));
    let result!: Promise<unknown>;
    const event = { request, respondWith: (p: Promise<unknown>) => { result = p; } };
    handlers.fetch(event);
    expect(await result).toBe(response);
    expect(cache.put).toHaveBeenCalledWith(request, 'copy');
    cache.match.mockImplementation(async (key: unknown) => key === '/index.html' ? 'offline page' : undefined);
    handlers.fetch(event);
    expect(await result).toBe('offline page');
  });

  it('serves the network response when the cache is full', async () => {
    const { handlers, cache, fetch } = setup();
    const request = { method: 'GET', url: 'https://app.test/assets/diary.js' };
    const response = { status: 200, ok: true, clone: () => 'copy' };
    fetch.mockResolvedValue(response);
    cache.put.mockRejectedValue(new DOMException('Cache full', 'QuotaExceededError'));
    let result!: Promise<unknown>;
    handlers.fetch({ request, respondWith: (p: Promise<unknown>) => { result = p; } });
    expect(await result).toBe(response);
    expect(cache.put).toHaveBeenCalledWith(request, 'copy');
    expect(cache.match).not.toHaveBeenCalled();
  });

  it('serves a successful network response when cache storage cannot open', async () => {
    const { handlers, caches, fetch } = setup();
    const response = { ok: true, clone: () => 'copy' };
    fetch.mockResolvedValue(response);
    caches.open.mockRejectedValue(new Error('CacheStorage unavailable'));
    let result!: Promise<unknown>;
    handlers.fetch({
      request: { method: 'GET', url: 'https://app.test/assets/index.js' },
      respondWith: (p: Promise<unknown>) => { result = p; },
    });
    expect(await result).toBe(response);
  });

  it('ignores external and non-GET requests', () => {
    const { handlers } = setup();
    const respondWith = vi.fn();
    handlers.fetch({ request: { method: 'GET', url: 'https://other.test/api' }, respondWith });
    handlers.fetch({ request: { method: 'POST', url: 'https://app.test/api' }, respondWith });
    expect(respondWith).not.toHaveBeenCalled();
  });
});
