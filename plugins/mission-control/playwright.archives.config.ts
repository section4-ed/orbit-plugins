import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/archives',
  workers: 1,
  use: { browserName:'chromium', serviceWorkers:'block', viewport:{width:430, height:730} },
})
