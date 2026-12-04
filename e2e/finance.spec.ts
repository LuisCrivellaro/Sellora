import { expect, openPage, test } from "./support";

test.describe("Financeiro › Rentabilidade", () => {
  test("troca período, base e agrupamento e abre o financeiro do projeto", async ({ page }) => {
    await openPage(page, "/financeiro", /Gestão\s*Financeira/);

    const card = page.getByRole("region", { name: "Rentabilidade", exact: true });
    await card.scrollIntoViewIfNeeded();

    const period = card.getByRole("radiogroup", { name: "Período da rentabilidade" });
    await period.getByRole("radio", { name: "Tudo" }).click();
    await expect(period.getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "true");

    const comparison = card.getByRole("region", { name: "Comparação realizado, previsto e estimado" });
    await expect(comparison).toBeVisible();
    await expect(comparison.locator("caption")).toHaveText(/período tudo/);

    const basis = card.getByRole("radiogroup", { name: "Base dos valores da tabela" });
    await basis.getByRole("radio", { name: "Estimado" }).click();
    await expect(basis.getByRole("radio", { name: "Estimado" })).toHaveAttribute("aria-checked", "true");
    await expect(card.locator("caption", { hasText: /base estimado, período tudo/ })).toHaveCount(1);

    await card.getByRole("radio", { name: "Cliente", exact: true }).click();
    await expect(card.locator("caption", { hasText: /Rentabilidade por cliente, base estimado/ })).toHaveCount(1);

    // Por projeto, o nome abre o financeiro do projeto (?projeto=).
    await card.getByRole("radio", { name: "Projeto", exact: true }).click();
    const projectLink = card.getByRole("button", { name: /^Financeiro do projeto / }).first();
    const label = ((await projectLink.getAttribute("aria-label")) ?? "").replace("Financeiro do projeto ", "");
    await projectLink.click();
    await expect(page).toHaveURL(/[?&]projeto=/);
    await expect(page.getByRole("dialog", { name: label })).toBeVisible();
  });
});
