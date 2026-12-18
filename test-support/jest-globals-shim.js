// Lets the Jest-style suites run unchanged under Vitest (used for Stryker mutation runs).
import { vi, describe, test, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
export const jest = vi;
export { describe, test, it, expect, beforeEach, afterEach, beforeAll, afterAll };
