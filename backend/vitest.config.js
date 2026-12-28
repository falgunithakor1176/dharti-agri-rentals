import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration suites share PostgreSQL database dharti_agri_test;
    // run files sequentially so schema resets never race across workers.
    fileParallelism: false,
  },
});
