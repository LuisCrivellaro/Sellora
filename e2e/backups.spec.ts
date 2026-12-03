import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { e2eDirs, expect, openPage, test } from "./support";

type Manifest = { id: string; kind: string; createdAt: string; counts: Record<string, number> };

/** Backups completos na pasta temporária do E2E (pastas com manifesto; `.partial` fica de fora). */
async function manualBackups(): Promise<Manifest[]> {
  const { backups } = e2eDirs();
  const folders = await readdir(backups, { withFileTypes: true }).catch(() => []);
  const manifests: Manifest[] = [];
  for (const dir of folders.filter((d) => d.isDirectory())) {
    const raw = await readFile(path.join(backups, dir.name, "manifest.json"), "utf8").catch(() => null);
    if (raw) manifests.push(JSON.parse(raw) as Manifest);
  }
  return manifests.filter((m) => m.kind === "manual").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

test.describe("Configurações › Backups", () => {
  test("faz backup manual, grava na pasta isolada e baixa o CRM íntegro", async ({ page }) => {
    await openPage(page, "/configuracoes", "Configurações");
    // Numa pasta vazia o filtro só aparece depois do primeiro backup; conta pelo disco.
    const filter = page.getByRole("radio", { name: /^Manuais \(\d+\)$/ });
    const before = await manualBackups();

    const button = page.getByRole("button", { name: "Fazer backup agora" });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeEnabled();
    await button.click();
    await expect(page.getByRole("status").getByText("Backup criado")).toBeVisible({ timeout: 60_000 });
    await expect(filter).toHaveText(`Manuais (${before.length + 1})`);
    await filter.click();

    // No disco: um backup manual a mais, com manifesto, dentro da pasta temporária do E2E.
    const after = await manualBackups();
    expect(after).toHaveLength(before.length + 1);
    const created = after[0];
    expect(created.counts.leads).toBeGreaterThan(0);

    // Baixar o CRM do backup mais recente: arquivo JSON válido com os leads da demonstração.
    const download = page.getByRole("button", { name: /^Baixar o CRM do backup de / }).first();
    const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
    expect(file.suggestedFilename()).toBe(`sellora-crm-${created.id.slice(0, 16)}.json`);
    const crm = JSON.parse(await readFile((await file.path())!, "utf8")) as { leads?: unknown[] };
    expect(Array.isArray(crm.leads)).toBe(true);
    expect(crm.leads!.length).toBe(created.counts.leads);
  });

  test.describe("servidor local fora no meio do pedido", () => {
    // O pedido derrubado gera "Failed to load resource" no console: esperado neste teste.
    test.use({ allowedConsoleError: /^Failed to load resource: net::ERR_CONNECTION_REFUSED$/ });

    test("avisa que nada foi alterado e não grava backup", async ({ page }) => {
      await openPage(page, "/configuracoes", "Configurações");
      const button = page.getByRole("button", { name: "Fazer backup agora" });
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeEnabled();
      const before = (await manualBackups()).length;

      await page.route("**/api/backups", (route) => (route.request().method() === "POST" ? route.abort("connectionrefused") : route.continue()));
      await button.click();

      const toast = page.getByRole("status");
      await expect(toast.getByText("Backup não criado")).toBeVisible();
      await expect(toast.getByText("O servidor local não respondeu. Nada foi alterado.")).toBeVisible();
      await expect(button).toBeEnabled();
      expect(await manualBackups()).toHaveLength(before);

      // Servidor de volta: o mesmo botão funciona sem recarregar.
      await page.unroute("**/api/backups");
      await button.click();
      await expect(toast.getByText("Backup criado")).toBeVisible({ timeout: 60_000 });
    });
  });
});
