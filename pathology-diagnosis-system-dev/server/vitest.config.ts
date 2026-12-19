import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    // setup 里以动态 import 触发建库,顺序由各测试文件的 beforeAll(initDb) 兜底保证
    hookTimeout: 30_000,
  },
});
