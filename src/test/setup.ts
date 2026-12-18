import '@testing-library/jest-dom';
import { Storage } from 'happy-dom';
import { beforeEach, vi } from 'vitest';

// Node 26 exposes a native localStorage getter even in DOM test environments.
// Use a fresh browser-compatible storage for every test.
beforeEach(() => {
  vi.stubGlobal('localStorage', new Storage());
});
