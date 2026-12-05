import { expect, openPage, test, uniqueName } from "./support";

/**
 * Avisos pelo sistema operacional (opcionais). O navegador de teste recebe a permissão e o `Notification`
 * é substituído por um registro em `window.__alerts`: nada aparece de verdade na tela do sistema.
 */
test.describe("Avisos do sistema operacional", () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(["notifications"]);
    await context.addInitScript(() => {
      const w = window as unknown as { __alerts: { title: string; body: string }[] };
      w.__alerts = JSON.parse(sessionStorage.getItem("__alerts") || "[]");
      class FakeNotification {
        static permission = "granted";
        static requestPermission = async () => "granted";
        onclick: (() => void) | null = null;
        constructor(title: string, options?: { body?: string }) {
          w.__alerts.push({ title, body: options?.body ?? "" });
          sessionStorage.setItem("__alerts", JSON.stringify(w.__alerts));
        }
        close() {}
      }
      (window as unknown as { Notification: unknown }).Notification = FakeNotification;
    });
  });

  test("ao ligar não avisa o que já estava no sino; avisa uma vez um urgente novo", async ({ page }) => {
    await openPage(page, "/configuracoes#follow-ups", "Configurações");
    const toggle = page.getByLabel(/Avisar também pelo sistema operacional/);
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(page.getByRole("status").getByText("Avisos do sistema ligados")).toBeVisible();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("sellora.notices.desktop.v1") || "{}"));
    expect(stored.enabled).toBe(true);
    expect(Object.keys(stored.notified).length, "urgentes da base de demonstração marcados como já vistos").toBeGreaterThan(0);
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { __alerts: unknown[] }).__alerts)).toEqual([]);

    // Um lead novo com a próxima ação vencida ontem vira um aviso urgente novo.
    const name = uniqueName("Barbearia Navalha");
    await page.evaluate((leadName) => {
      const db = JSON.parse(localStorage.getItem("sellora.db.v1") || "{}");
      const base = db.leads[0];
      const yesterday = new Date(Date.now() - 86_400_000).toISOString();
      db.leads.unshift({ ...base, id: crypto.randomUUID(), name: leadName, stage: "contatado", nextAction: "Ligar de novo", nextActionAt: yesterday, demo: null, clientId: null });
      localStorage.setItem("sellora.db.v1", JSON.stringify(db));
    }, name);
    await page.reload();
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __alerts: { title: string }[] }).__alerts.map((a) => a.title)), { timeout: 15_000 }).toEqual([expect.stringContaining(name)]);

    // Recarregar não repete o mesmo aviso.
    await page.reload();
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { __alerts: unknown[] }).__alerts)).toHaveLength(1);
  });
});
