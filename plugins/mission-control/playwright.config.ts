import { defineConfig } from '@playwright/test'

const port = Number(process.env.MISSION_CONTROL_PREVIEW_PORT ?? 4176)
const url = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: 'tests/preview',
  workers: 2,
  use: { baseURL: url, browserName: 'chromium', serviceWorkers: 'block' },
  webServer: {
    command: `node node_modules/vite/bin/vite.js --config vite.preview.config.ts --port ${port}`,
    url,
    reuseExistingServer: false,
  },
})
