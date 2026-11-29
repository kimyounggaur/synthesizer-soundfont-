import { defineConfig, devices } from '@playwright/test';

const previewPort = 4173;
const devPort = 5173;
const previewUrl = `http://127.0.0.1:${previewPort}/synthesizer-soundfont-/`;
const devUrl = `http://127.0.0.1:${devPort}/synthesizer-soundfont-/`;
export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      args: ['--autoplay-policy=document-user-activation-required'],
    },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'e2e', testMatch: 'e2e/**/*.spec.ts', use: { baseURL: previewUrl } },
    { name: 'audio', testMatch: 'audio/**/*.spec.ts', use: { baseURL: devUrl } },
  ],
  webServer: [
    {
      command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${previewPort} --strictPort`,
      url: previewUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${devPort} --strictPort`,
      url: devUrl,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
