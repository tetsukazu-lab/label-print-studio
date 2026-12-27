import { defineConfig } from '@playwright/test';

const PORT = 4173;
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results/e2e',
  timeout: 60_000,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}/label-print-studio/`,
    viewport: { width: 1280, height: 720 },
    locale: 'ja-JP',
    // ロケールがないとLinuxのChromeは日本語のファイル名を「download」に変える
    launchOptions: { env: { ...process.env, LC_ALL: 'C.UTF-8' } as Record<string, string> },
    trace: process.env.CI ? 'off' : 'retain-on-failure',
  },
  // 配布するものと同じビルド結果を、同じ base path で試す
  webServer: { command: `npm run preview -- --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: !process.env.CI },
});
