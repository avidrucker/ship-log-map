import { vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
globalThis.jest = vi;
globalThis.__DEV__ = true;
