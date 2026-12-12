// Test setup: jest-dom matchers, dialog polyfill, and per-test cleanup.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// jsdom has no native <dialog>, which Modal and ConfirmDialog rely on.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
  };
}

// Blob URLs are mocked so useAuthedObjectUrl can be asserted by counting calls.
let blobCounter = 0;
URL.createObjectURL = vi.fn(() => `blob:mock-${++blobCounter}`);
URL.revokeObjectURL = vi.fn();

afterEach(() => {
  cleanup();
  window.localStorage?.clear();
  vi.clearAllMocks();
});
