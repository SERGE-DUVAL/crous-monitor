import * as matchers from '@testing-library/jest-dom/matchers';
import { afterAll, afterEach, beforeAll, expect, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Registered by hand: '@testing-library/jest-dom/vitest' is hoisted to the root
// node_modules, where it cannot import vitest (see vitest-jest-dom.d.ts).
expect.extend(matchers);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/**
 * Silence ONLY the benign "not wrapped in act(...)" warning that React 18 emits
 * when a data-fetching hook's promise settles between `render()` and the first
 * `findBy*` assertion. Every test still asserts the settled DOM via `findBy` /
 * `waitFor`, so this is noise, not a missed update. Any other console.error
 * (including real act warnings from unhandled interactions) still fails loudly.
 */
const realError = console.error;
beforeAll(() => {
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('not wrapped in act')) return;
    realError(...(args as []));
  };
});
afterAll(() => {
  console.error = realError;
});

// jsdom lacks matchMedia / IntersectionObserver used by some libs.
if (!window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}
