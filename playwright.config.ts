/**
 * Testes de responsividade (Playwright).
 *
 * O Playwright NÃO está em package.json: instale-o só para rodar os testes,
 * sem alterar o lockfile:
 *
 *   npm i --no-save @playwright/test@1
 *   npx playwright install chromium webkit
 *   npx playwright test
 *
 * Os testes usam o laboratório /dev/ui-lab (existe só em `next dev`, com dados
 * fictícios), então não precisam de Supabase nem de login.
 * Veja docs/mobile-first.md.
 */
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // Motor Chromium (Android / Chrome / Edge / Samsung Internet).
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // Motor WebKit (Safari / todos os navegadores do iOS). Emulação: não
    // substitui o teste em iPhone real.
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/dev/ui-lab`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
