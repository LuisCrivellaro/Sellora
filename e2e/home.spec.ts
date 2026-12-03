import { expect, expectNoHorizontalScroll, openPage, test } from "./support";

test.describe("Home em demonstração", () => {
  test("abre com a base fictícia rotulada, indicadores e fila do dia @celular", async ({ page }) => {
    await openPage(page, "/dashboard", "Visão geral");

    // Dados fictícios sempre rotulados como demonstração (regra do projeto).
    await expect(page.getByText(/Modo demonstração: registros fictícios gravados apenas neste navegador/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Leads captados" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Vendas fechadas" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Indicadores da operação" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fila do dia" })).toBeVisible();

    await expectNoHorizontalScroll(page);
  });

  test("navega pela barra lateral até Leads e Financeiro", async ({ page }) => {
    await openPage(page, "/dashboard", "Visão geral");
    const nav = page.getByRole("navigation").first();

    await nav.getByRole("link", { name: "Leads", exact: true }).click();
    await expect(page).toHaveURL(/\/leads$/);
    await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible();

    await nav.getByRole("link", { name: "Financeiro", exact: true }).click();
    await expect(page).toHaveURL(/\/financeiro$/);
    await expect(page.getByRole("heading", { level: 1, name: /Gestão\s*Financeira/ })).toBeVisible();
  });
});
