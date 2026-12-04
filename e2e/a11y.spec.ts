import { expect, expectAccessible, openPage, test } from "./support";

const PAGES: [string, string | RegExp][] = [
  ["/dashboard", "Visão geral"],
  ["/leads", "Leads"],
  ["/leads?aba=pipeline", "Leads"],
  ["/leads?aba=demos", "Leads"],
  ["/clientes", "Clientes"],
  ["/projetos", "Projetos"],
  ["/propostas", "Propostas"],
  ["/financeiro", /Gestão\s*Financeira/],
  ["/configuracoes", "Configurações"],
  ["/dashboard/cloud-3d", /.+/],
];

test.describe("Acessibilidade (axe, WCAG 2.2 AA)", () => {
  for (const [url, heading] of PAGES) {
    test(`${url} sem violações @celular`, async ({ page }) => {
      await openPage(page, url, heading);
      // Gráficos e listas entram com animação curta; o axe mede o estado final.
      await page.waitForTimeout(800);
      await expectAccessible(page, url);
    });
  }

  test("diálogos, popovers e menus abertos @celular", async ({ page }) => {
    await openPage(page, "/leads", "Leads");

    await page.getByRole("button", { name: "Novo lead" }).click();
    const form = page.getByRole("dialog", { name: "Novo lead" });
    await form.getByRole("button", { name: "Cadastrar lead" }).click();
    await expect(form.getByLabel("Estabelecimento")).toHaveAttribute("aria-invalid", "true");
    await expectAccessible(page, "formulário Novo lead com erros");
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();

    await page.getByRole("button", { name: /^Abrir detalhes de / }).filter({ visible: true }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectAccessible(page, "ficha do lead");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.getByRole("button", { name: /^Filtrar/ }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectAccessible(page, "filtros abertos");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    // Avisos: o foco vai para o painel (anunciado como "Avisos"), sem abrir a dica do primeiro botão.
    const bell = page.getByRole("button", { name: /^Avisos/ });
    await bell.click();
    await expect(page.getByRole("dialog", { name: "Avisos" })).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await expectAccessible(page, "avisos abertos");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(bell).toBeFocused();

    const userMenu = page.getByRole("button", { name: /^Menu do usuário/ });
    await userMenu.click();
    await expect(page.getByRole("menu")).toBeVisible();
    // Menu não modal: o título da página continua exposto ao leitor de tela.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // "region" (boa prática, não critério WCAG): o menu aberto fica num portal, fora dos marcos da página;
    // é um pop-up temporário ligado ao botão (aria-controls) e some com Esc, Tab ou clique fora.
    await expectAccessible(page, "menu do usuário aberto", { skip: ["region"] });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(userMenu).toBeFocused();
  });
});
