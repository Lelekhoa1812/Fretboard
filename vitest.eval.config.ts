import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// The live coach eval: only evals/, one question at a time, and only when EVAL_URL names a running app.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./', import.meta.url)) } },
  test: { include: ['evals/**/*.eval.ts'], fileParallelism: false, testTimeout: 180_000 },
});
