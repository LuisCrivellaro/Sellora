import { rm } from "node:fs/promises";
import path from "node:path";
import type { Browser, Page } from "@playwright/test";
import { e2eDirs, expect, expectAccessible, expectNoHorizontalScroll, openPage, test } from "./support";

const PIN = "2468";
const lockFile = () => path.join(e2eDirs().data, "security", "app-lock.json");

/** Os outros testes usam a mesma pasta de dados: o bloqueio nunca fica ligado depois daqui. */
test.afterAll(async () => {
  await rm(lockFile(), { force: true });
});

async function lockCard(page: Page) {
  await openPage(page, "/configuracoes", "Configurações");
  const card = page.getByRole("region", { name: "Bloqueio do app" }).or(page.locator("section").filter({ has: page.getByRole("heading", { name: "Bloqueio do app" }) })).first();
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByText(/Ligado|Desligado/).first()).toBeVisible();
  return card;
}

const lockScreen = (page: Page) => page.getByRole("heading", { level: 1, name: "Digite o PIN para continuar" });

async function freshWindow(browser: Browser) {
  // Perfil novo = app reaberto: sem o cookie da sessão desbloqueada.
  const context = await browser.newContext({ locale: "pt-BR" });
  return { context, page: await context.newPage() };
}

test.describe.serial("Bloqueio do app", () => {
  // PIN errado responde 401 de propósito; o navegador registra isso no console.
  test.use({ allowedConsoleError: /status of 401 \(Unauthorized\)$/ });

  test("liga com PIN, bloqueia, recusa PIN errado e desbloqueia", async ({ page, browser }) => {
    const card = await lockCard(page);
    await expect(card.getByText("Desligado", { exact: true })).toBeVisible();

    // PINs diferentes: recusado, foco no campo com erro.
    await card.getByLabel("PIN", { exact: true }).fill(PIN);
    await card.getByLabel("Confirmar PIN").fill("2469");
    await card.getByRole("button", { name: "Ligar bloqueio" }).click();
    await expect(card.getByLabel("Confirmar PIN")).toHaveAttribute("aria-invalid", "true");
    await expect(card.getByLabel("Confirmar PIN")).toBeFocused();

    await card.getByLabel("Confirmar PIN").fill(PIN);
    await card.getByRole("radiogroup", { name: "Bloquear sozinho depois de" }).getByRole("radio", { name: "5 min", exact: true }).click();
    await card.getByRole("button", { name: "Ligar bloqueio" }).click();
    await expect(page.getByRole("status").getByText("Bloqueio ligado")).toBeVisible();
    await expect(card.getByText("Ligado", { exact: true })).toBeVisible();

    // Quem ligou continua desbloqueado, inclusive ao recarregar.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Configurações" })).toBeVisible({ timeout: 60_000 });

    // Bloquear agora pelo menu do usuário.
    await page.getByRole("button", { name: /^Menu do usuário/ }).click();
    await page.getByRole("menuitem", { name: "Bloquear agora" }).click();
    await expect(lockScreen(page)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Configurações" })).toHaveCount(0);
    await expect(page.getByLabel("PIN")).toBeFocused();

    await page.getByLabel("PIN").fill("0000");
    await page.getByRole("button", { name: "Desbloquear" }).click();
    await expect(page.getByText("PIN incorreto.")).toBeVisible();
    await expect(page.getByLabel("PIN")).toHaveValue("");

    await page.getByLabel("PIN").fill(PIN);
    await page.getByRole("button", { name: "Desbloquear" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Configurações" })).toBeVisible({ timeout: 60_000 });

    // App reaberto (sem a sessão): começa bloqueado, sem montar o painel nem ler o CRM.
    const other = await freshWindow(browser);
    try {
      await other.page.goto("/leads");
      await expect(lockScreen(other.page)).toBeVisible({ timeout: 60_000 });
      await expect(other.page.getByRole("navigation")).toHaveCount(0);
      expect(await other.page.evaluate(() => window.localStorage.getItem("sellora.db.v1"))).toBeNull();
      await other.page.getByText("Esqueci o PIN").click();
      await expect(other.page.getByText(/app-lock\.json/).first()).toBeVisible();
      await expectAccessible(other.page, "tela de bloqueio");
      await other.page.setViewportSize({ width: 390, height: 844 });
      await expectNoHorizontalScroll(other.page);
      await other.page.getByLabel("PIN").fill(PIN);
      await other.page.getByRole("button", { name: "Desbloquear" }).click();
      await expect(other.page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible({ timeout: 60_000 });
    } finally {
      await other.context.close();
    }
  });

  test("bloqueia sozinho depois do tempo sem uso", async ({ browser }) => {
    const { context, page } = await freshWindow(browser);
    try {
      await page.clock.install();
      await page.goto("/configuracoes");
      await expect(lockScreen(page)).toBeVisible({ timeout: 60_000 });
      await page.getByLabel("PIN").fill(PIN);
      await page.getByRole("button", { name: "Desbloquear" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Configurações" })).toBeVisible({ timeout: 60_000 });

      await page.clock.fastForward("04:00");
      await expect(page.getByRole("heading", { level: 1, name: "Configurações" })).toBeVisible();
      await page.clock.fastForward("01:30");
      await expect(lockScreen(page)).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("desligar exige o PIN atual e o app volta a abrir direto", async ({ page, browser }) => {
    await page.goto("/configuracoes");
    await expect(lockScreen(page)).toBeVisible({ timeout: 60_000 });
    await page.getByLabel("PIN").fill(PIN);
    await page.getByRole("button", { name: "Desbloquear" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Configurações" })).toBeVisible({ timeout: 60_000 });
    const card = await lockCard(page);

    await card.getByRole("button", { name: "Desligar bloqueio" }).click();
    await expect(card.getByLabel("PIN atual")).toHaveAttribute("aria-invalid", "true");
    await card.getByLabel("PIN atual").fill("1111");
    await card.getByRole("button", { name: "Desligar bloqueio" }).click();
    await expect(card.getByText("PIN atual incorreto.")).toBeVisible();

    await card.getByLabel("PIN atual").fill(PIN);
    await card.getByRole("button", { name: "Desligar bloqueio" }).click();
    await expect(page.getByRole("status").getByText("Bloqueio desligado")).toBeVisible();
    await expect(card.getByText("Desligado", { exact: true })).toBeVisible();

    const other = await freshWindow(browser);
    try {
      await other.page.goto("/dashboard");
      await expect(other.page.getByRole("heading", { level: 1, name: "Visão geral" })).toBeVisible({ timeout: 60_000 });
    } finally {
      await other.context.close();
    }
  });
});
