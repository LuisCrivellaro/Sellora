import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * E2E (Fase 3E). Usa o navegador já instalado (Edge por padrão; nunca baixa navegadores)
 * e um `next dev` próprio na porta 3195, com dados e backups em uma pasta temporária
 * criada a cada execução. O CRM do modo local vive no localStorage, então cada teste
 * começa com a base de demonstração de um navegador novo. Supabase e nuvem ficam
 * desligados à força: nenhum teste toca dados reais nem serviço pago.
 *
 * A pasta é criada uma vez no processo principal e herdada pelos workers pela variável
 * de ambiente (o arquivo de configuração é avaliado de novo em cada worker).
 *
 * `npm run test:e2e:prod` roda os mesmos testes contra o build de produção (`next build` +
 * `next start`, como o app empacotado usa), com as mesmas variáveis vazias também no build.
 */
const PROD = process.env.npm_lifecycle_event === "test:e2e:prod" || process.env.SELLORA_E2E_PROD === "1";
const NEXT = "node node_modules/next/dist/bin/next";
const PORT = Number(process.env.SELLORA_E2E_PORT || 3195);
const baseURL = `http://127.0.0.1:${PORT}`;

process.env.SELLORA_E2E_DIR ||= mkdtempSync(path.join(os.tmpdir(), "sellora-e2e-"));
const root = process.env.SELLORA_E2E_DIR;
export const e2eDirs = { root, data: path.join(root, "dados"), backups: path.join(root, "backups") };

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results/e2e",
  // Um worker: o dev server compila sob demanda e a pasta de backups é compartilhada.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  globalTeardown: "./e2e/global-teardown.ts",
  use: {
    baseURL,
    // SELLORA_E2E_CHANNEL=chrome usa o Chrome instalado (macOS sem Edge, por exemplo).
    channel: process.env.SELLORA_E2E_CHANNEL || "msedge",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    acceptDownloads: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 900 } } },
    { name: "celular", grep: /@celular/, use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: {
    command: PROD ? `${NEXT} build && ${NEXT} start --port ${PORT} --hostname 127.0.0.1` : `${NEXT} dev --port ${PORT} --hostname 127.0.0.1`,
    url: `${baseURL}/dashboard`,
    // Um `next dev` já aberto nesta pasta impede outro (trava do Next): feche-o antes.
    reuseExistingServer: false,
    timeout: PROD ? 600_000 : 240_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      SELLORA_DATA_DIR: e2eDirs.data,
      SELLORA_BACKUP_DIR: e2eDirs.backups,
      // Vazio vence o .env.local (o Next não sobrescreve variáveis já definidas).
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      SELLORA_ANTHROPIC_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
