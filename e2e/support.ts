import path from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

/** Pastas da execução atual (criadas em playwright.config.ts e herdadas pelos workers). */
export function e2eDirs() {
  const root = process.env.SELLORA_E2E_DIR;
  if (!root) throw new Error("SELLORA_E2E_DIR ausente: rode pelo `npm run test:e2e`.");
  return { root, data: path.join(root, "dados"), backups: path.join(root, "backups") };
}

/**
 * Falha o teste se a página lançar erro não tratado ou registrar `console.error`.
 * Avisos do próprio React/Next em desenvolvimento que não são defeito do app podem
 * entrar em IGNORED com o motivo.
 */
const IGNORED: RegExp[] = [
  // O navegador pede /favicon.ico em algumas rotas; a ausência não é defeito do fluxo.
  /favicon\.ico/,
];

export const test = base.extend<{ allowedConsoleError: RegExp | null; pageErrors: string[] }>({
  /** Erro de console esperado por um teste específico (ex.: requisição derrubada de propósito). */
  allowedConsoleError: [null, { option: true }],
  pageErrors: [
    async ({ page, allowedConsoleError }, use) => {
      const errors: string[] = [];
      const ignored = allowedConsoleError ? [...IGNORED, allowedConsoleError] : IGNORED;
      page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
      page.on("console", (msg) => {
        if (msg.type() !== "error") return;
        const text = msg.text();
        if (ignored.some((re) => re.test(text) || re.test(msg.location().url))) return;
        errors.push(`console.error: ${text}`);
      });
      await use(errors);
      expect(errors, "erros no navegador durante o teste").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Espera o CRM local carregar (o shell mostra "Carregando…" até o store ficar pronto). */
export async function openPage(page: Page, url: string, heading: string | RegExp) {
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 60_000 });
}

/** A página não pode rolar para os lados (regra de layout do projeto). */
export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "largura extra que causa rolagem lateral (px)").toBeLessThanOrEqual(0);
}

/** Nome único por teste: evita confundir com os registros fictícios da demonstração. */
export function uniqueName(prefix: string) {
  return `${prefix} E2E ${Date.now().toString(36).slice(-5)}`;
}
