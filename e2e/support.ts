import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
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

/**
 * A página não pode rolar para os lados (regra de layout do projeto). Logo depois de `setViewportSize`
 * o cabeçalho leva um quadro para se reacomodar; por isso a medida é repetida por até 5 s e só falha
 * se a largura extra continuar.
 */
export async function expectNoHorizontalScroll(page: Page) {
  await expect.poll(
    () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    { message: "largura extra que causa rolagem lateral (px)", timeout: 5_000 },
  ).toBeLessThanOrEqual(0);
}

/** Nome único por teste: evita confundir com os registros fictícios da demonstração. */
export function uniqueName(prefix: string) {
  return `${prefix} E2E ${Date.now().toString(36).slice(-5)}`;
}

/** Critérios cobrados: WCAG 2.0/2.1/2.2 níveis A e AA e as boas práticas do axe. */
export const A11Y_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/**
 * Roda o axe-core na página como está (diálogos e menus abertos inclusive) e falha listando
 * cada regra violada com os elementos. Não substitui teclado e leitor de tela de verdade.
 */
export async function expectAccessible(page: Page, where: string, { skip = [] }: { skip?: string[] } = {}) {
  const { violations } = await new AxeBuilder({ page }).withTags(A11Y_TAGS).disableRules(skip).analyze();
  const report = violations.map((v) => `${v.id} (${v.impact}): ${v.help} → ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} ${n.html.slice(0, 160)}`).join(" | ")}`);
  expect(report, `violações de acessibilidade em ${where}`).toEqual([]);
}
