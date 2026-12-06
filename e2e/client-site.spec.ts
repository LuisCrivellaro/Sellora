import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createLeadDemo, leadDemoSchema } from "../src/lib/demos/model";
import { writeSite } from "../src/lib/demos/v6/store";
import { createZip, readZip } from "../src/lib/demos/v6/zip";
import { e2eDirs, expect, expectAccessible, expectNoHorizontalScroll, test } from "./support";

const HTML = "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><title>Padaria E2E</title><link rel=\"stylesheet\" href=\"css/site.css\"></head><body><h1>Padaria E2E</h1><a href=\"sobre/\">Sobre</a></body></html>";
const CSS = "body{background:rgb(246, 239, 228)}";
const SOBRE = "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><title>Sobre</title><link rel=\"stylesheet\" href=\"../css/site.css\"></head><body><h1>Sobre</h1></body></html>";
const zip = () => createZip([
  { name: "padaria-e2e/index.html", data: Buffer.from(HTML) },
  { name: "padaria-e2e/css/site.css", data: Buffer.from(CSS) },
  { name: "padaria-e2e/sobre/index.html", data: Buffer.from(SOBRE) },
  { name: "padaria-e2e/.DS_Store", data: Buffer.from("x") },
]);

test.describe("Projetos › Site final", () => {
  test("importa o ZIP como versão, abre a prévia, baixa o pacote, registra a aprovação e não marca publicado sem conferir", async ({ page, context }) => {
    // Projeto da demonstração ainda sem site no ar (Padaria Trigo Dourado, etapa Publicação).
    // A ficha abre como painel modal por cima da lista (o título da página fica oculto para leitores de tela).
    await page.goto("/projetos?id=proj_demo00a8");
    const section = page.locator("section[aria-labelledby='site-final']");
    await expect(section.getByText("Guarde aqui cada versão do site")).toBeVisible({ timeout: 60_000 });

    await section.locator("input[type=file]").setInputFiles({ name: "padaria-e2e.zip", mimeType: "application/zip", buffer: zip() });
    await expect(page.getByRole("status").getByText("Versão 1 guardada")).toBeVisible();
    const versions = section.getByRole("list", { name: "Versões do site final" });
    await expect(versions.getByRole("button", { name: /Versão 1 .* 3 arquivos/ })).toBeVisible();
    await expect(versions.getByText("Sem aprovação")).toBeVisible();

    // Prévia no Chrome: o CSS carrega (CSP com sandbox não bloqueia os próprios arquivos) e "sobre/" abre a página da pasta.
    const href = await section.getByRole("link", { name: "Abrir prévia" }).getAttribute("href");
    const preview = await context.newPage();
    await preview.goto(href!);
    await expect(preview.getByRole("heading", { name: "Padaria E2E" })).toBeVisible();
    expect(await preview.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(246, 239, 228)");
    await preview.getByRole("link", { name: "Sobre" }).click();
    await expect(preview.getByRole("heading", { name: "Sobre" })).toBeVisible();
    expect(await preview.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(246, 239, 228)");
    await preview.close();

    // ZIP para publicar: os mesmos bytes importados, sem o lixo do sistema, numa pasta site-<cliente>-v1.
    const downloadEvent = page.waitForEvent("download");
    await section.getByRole("link", { name: "Baixar ZIP" }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toMatch(/^site-.+-v1\.zip$/);
    const files = readZip(await readFile((await download.path())!));
    const folder = download.suggestedFilename().slice(0, -4);
    expect([...files.keys()].sort()).toEqual([`${folder}/css/site.css`, `${folder}/index.html`, `${folder}/sobre/index.html`]);
    expect(files.get(`${folder}/index.html`)?.toString()).toBe(HTML);

    // Sem aprovação salva, conferir fica bloqueado.
    const verify = section.getByRole("button", { name: "Conferir" });
    await section.getByLabel("Endereço publicado").fill("https://sellora-e2e.invalid");
    await expect(verify).toBeDisabled();

    await section.getByText("Chamada principal testada").click();
    await section.getByText("O cliente aprovou esta versão por escrito").click();
    await section.getByLabel("Como aprovou").fill("ok");
    await section.getByRole("button", { name: "Salvar revisão" }).click();
    await expect(section.getByRole("alert")).toHaveText(/Diga como o cliente aprovou/);
    await section.getByLabel("Como aprovou").fill("Teste E2E: aprovação fictícia");
    await section.getByRole("button", { name: "Salvar revisão" }).click();
    await expect(versions.getByText("Aprovada pelo cliente")).toBeVisible();
    await expect(versions.getByText("Checklist 1/9")).toBeVisible();

    // Endereço que não existe (.invalid nunca resolve): "não abriu" e o projeto continua sem site no ar.
    await expect(verify).toBeEnabled();
    await verify.click();
    await expect(section.getByText("https://sellora-e2e.invalid/ não abriu.")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("section[aria-labelledby='site-no-ar']").getByRole("button", { name: "Cadastrar site" })).toBeVisible();

    await expectAccessible(page, "site final do projeto");
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalScroll(page);
  });

  test("começa pela demo V6 do lead: a versão 1 leva os mesmos arquivos da demo", async ({ page }) => {
    // Demo V6 gravada direto na pasta de dados do E2E (sem gerar nada) e ligada ao lead de um projeto da demonstração.
    process.env.SELLORA_DATA_DIR = e2eDirs().data;
    const siteId = randomUUID();
    const files = await writeSite(siteId, new Map([["index.html", Buffer.from(HTML.replace("css/site.css", "styles.css"))], ["styles.css", Buffer.from(CSS)]]), {});

    await page.goto("/projetos");
    await expect(page.getByRole("heading", { level: 1, name: "Projetos" })).toBeVisible({ timeout: 60_000 });
    const crm = JSON.parse((await page.evaluate(() => localStorage.getItem("sellora.db.v1")))!);
    // Projeto cujo cliente veio de um lead, sem o projeto do outro teste (que já tem versão guardada).
    const project = crm.projects.find((p: { id: string; clientId: string }) => p.id !== "proj_demo00a8" && crm.clients.find((c: { id: string; leadId?: string }) => c.id === p.clientId)?.leadId);
    expect(project, "projeto da demonstração com cliente vindo de lead").toBeTruthy();
    const lead = crm.leads.find((l: { id: string }) => l.id === crm.clients.find((c: { id: string }) => c.id === project.clientId).leadId);
    const base = createLeadDemo(lead);
    lead.demo = leadDemoSchema.parse({
      ...base, version: 6, conceptId: undefined, design: undefined, creation: undefined,
      site: {
        id: siteId, generator: "v6", title: "Demo E2E", createdAt: new Date().toISOString(), files, images: [], preview: false,
        qa: { status: "passed", browser: "executed", rounds: 0, issues: [] },
        summary: { headline: "Padaria E2E", texts: [], fonts: [], palette: [], sections: ["inicio"], hero: "texto", signature: "e2e" },
      },
    });
    await page.evaluate((db) => localStorage.setItem("sellora.db.v1", db), JSON.stringify(crm));

    await page.goto(`/projetos?id=${project.id}`);
    const section = page.locator("section[aria-labelledby='site-final']");
    await section.getByRole("button", { name: "Começar pela demo do lead" }).click({ timeout: 60_000 });
    await expect(page.getByRole("status").getByText("Versão 1 guardada")).toBeVisible();
    const versions = section.getByRole("list", { name: "Versões do site final" });
    await expect(versions.getByRole("button", { name: /Versão 1 .* copiada da demo .* 2 arquivos/ })).toBeVisible();
    await expect(section.getByRole("button", { name: "Nova versão da demo" })).toBeVisible();

    const downloadEvent = page.waitForEvent("download");
    await section.getByRole("link", { name: "Baixar ZIP" }).click();
    const download = await downloadEvent;
    const zipped = readZip(await readFile((await download.path())!));
    const folder = download.suggestedFilename().slice(0, -4);
    expect(zipped.get(`${folder}/styles.css`)?.toString()).toBe(CSS);
    expect([...zipped.keys()].sort()).toEqual([`${folder}/index.html`, `${folder}/styles.css`]);
  });
});
