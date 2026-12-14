import { mock } from 'node:test';
mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) });
