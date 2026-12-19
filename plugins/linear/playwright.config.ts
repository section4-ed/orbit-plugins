import { defineConfig } from '@playwright/test'

const url = 'http://127.0.0.1:4174'

export default defineConfig({
  testDir: 'tests/preview',
  workers: 2,
  use: { baseURL: url, browserName: 'chromium', serviceWorkers: 'block' },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --config vite.preview.config.ts --port 4174',
    url,
    reuseExistingServer: false,
  },
})
