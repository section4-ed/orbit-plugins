import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    exclude: [...configDefaults.exclude, 'tests/live/**', 'tests/preview/**', '**/*.live.test.{ts,tsx}'],
  },
})
