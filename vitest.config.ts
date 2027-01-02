import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['viewer/tests/unit/**/*.test.ts'] } });
