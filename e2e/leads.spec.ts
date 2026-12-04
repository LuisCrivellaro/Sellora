import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalScroll, openPage, test, uniqueName } from "./support";

async function createLead(page: Page, name: string) {
  await page.getByRole("button", { name: "Novo lead" }).click();
  const dialog = page.getByRole("dialog", { name: "Novo lead" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Estabelecimento").fill(name);
  await dialog.getByLabel("Cidade").fill("Campinas");
  await dialog.getByLabel("UF").fill("sp");
  await dialog.getByRole("button", { name: "Cadastrar lead" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status").getByText("Lead cadastrado")).toBeVisible();
  // Depois de cadastrar, a ficha do lead abre sozinha; fechar volta à lista.
  const detail = page.getByRole("dialog", { name });
  await expect(detail.getByRole("heading", { level: 2, name })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detail).toBeHidden();
}

test.describe("Leads", () => {
  test("recusa cadastro sem os campos obrigatórios e mantém o formulário aberto", async ({ page }) => {
    await openPage(page, "/leads", "Leads");
    await page.getByRole("button", { name: "Novo lead" }).click();
    const dialog = page.getByRole("dialog", { name: "Novo lead" });
    await dialog.getByRole("button", { name: "Cadastrar lead" }).click();

    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Estabelecimento")).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByLabel("Cidade")).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByLabel("Estabelecimento")).toBeFocused();
  });

  test("cadastra um lead, encontra na busca e o mantém depois de recarregar @celular", async ({ page }) => {
    const name = uniqueName("Cantina Alvorada");
    await openPage(page, "/leads", "Leads");
    await createLead(page, name);

    await page.getByRole("searchbox", { name: "Buscar leads" }).fill(name);
    const row = page.getByText(name, { exact: true }).filter({ visible: true }).first();
    await expect(row).toBeVisible();

    // CRM local: gravado no localStorage deste navegador, sobrevive ao recarregar.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("searchbox", { name: "Buscar leads" }).fill(name);
    await expect(page.getByText(name, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    const stored = await page.evaluate(() => window.localStorage.getItem("sellora.db.v1") ?? "");
    expect(stored).toContain(name);

    await expectNoHorizontalScroll(page);
  });

  test("move o lead no pipeline pelo menu do cartão e a etapa persiste", async ({ page }) => {
    const name = uniqueName("Barbearia Ipê");
    await openPage(page, "/leads?visao=kanban", "Leads");
    await createLead(page, name);
    await page.getByRole("searchbox", { name: "Buscar leads" }).fill(name);

    const pipeline = page.getByRole("region", { name: "Pipeline em colunas por etapa" });
    await expect(pipeline.getByRole("region", { name: /^Novo: 1 leads$/ }).getByText(name)).toBeVisible();

    await pipeline.getByRole("button", { name: `Mover ${name} para outra etapa` }).click();
    await page.getByRole("menuitem", { name: "Contatado", exact: true }).click();

    await expect(page.getByRole("status").getByText("Movido para Contatado")).toBeVisible();
    await expect(pipeline.getByRole("region", { name: /^Contatado: 1 leads$/ }).getByText(name)).toBeVisible();
    await expect(pipeline.getByRole("region", { name: /^Novo: 0 leads$/ })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("searchbox", { name: "Buscar leads" }).fill(name);
    await expect(page.getByRole("region", { name: /^Contatado: 1 leads$/ }).getByText(name)).toBeVisible();
  });
});
