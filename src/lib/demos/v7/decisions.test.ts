import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { templateCatalog, templatePreviewFile } from "./catalog";
import { NO_FACTS } from "./content";
import { TemplateDecisionError, decideTemplate, effectiveStatus, loadDecidedLibrary, readDecisions } from "./decisions";
import { loadLibrary } from "./library";
import { selectTemplate } from "./select";

/** Governança: só o dono aprova, a aprovação vale por versão e nunca altera os arquivos da biblioteca. */
const root = path.resolve(__dirname, "../../../..");
const burger = { name: "Brasa Smash", city: "Campinas", uf: "SP", segment: "restaurantes", category: "Hamburgueria" };
let data = "";

beforeEach(async () => {
  data = path.join(process.cwd(), "test-results", "v7-decisions", randomUUID());
  vi.stubEnv("SELLORA_DATA_DIR", data);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("decisões do dono sobre templates", () => {
  it("sem decisão nenhum template entra na seleção automática; aprovado entra, e só na versão aprovada", async () => {
    const before = await loadDecidedLibrary(root);
    expect(before.templates.every((t) => t.manifest.status !== "approved")).toBe(true);
    expect(selectTemplate(before.templates.map((t) => t.manifest), burger, NO_FACTS, []).chosen).toBeNull();

    const manifestBefore = await readFile(path.join(root, "template-library/templates/hamburguerias/artesanal/template.json"), "utf8");
    const decision = await decideTemplate("artesanal", "approved", "Prévias conferidas", root);
    expect(decision).toMatchObject({ status: "approved", note: "Prévias conferidas" });
    // A biblioteca empacotada não muda: a decisão fica nos dados do aplicativo.
    expect(await readFile(path.join(root, "template-library/templates/hamburguerias/artesanal/template.json"), "utf8")).toBe(manifestBefore);

    const after = await loadDecidedLibrary(root);
    expect(after.templates.find((t) => t.manifest.id === "artesanal")?.manifest.status).toBe("approved");
    expect(selectTemplate(after.templates.map((t) => t.manifest), burger, NO_FACTS, []).chosen?.id).toBe("artesanal");

    const manifest = after.templates.find((t) => t.manifest.id === "artesanal")!.manifest;
    expect(effectiveStatus({ ...manifest, version: "9.9.9", status: "review" }, decision)).toBe("review");
  });

  it("manifesto empacotado como approved sem decisão do dono volta a review", async () => {
    const { templates } = await loadLibrary(root);
    expect(effectiveStatus({ ...templates[0].manifest, status: "approved" }, undefined)).toBe("review");
  });

  it("recusar e desativar tiram o template da escolha; voltar para revisão também", async () => {
    await decideTemplate("artesanal", "approved", "", root);
    await decideTemplate("artesanal", "rejected", "", root);
    const library = await loadDecidedLibrary(root);
    expect(library.templates.find((t) => t.manifest.id === "artesanal")?.manifest.status).toBe("rejected");
    expect(selectTemplate(library.templates.map((t) => t.manifest), burger, NO_FACTS, []).chosen).toBeNull();
  });

  it("licença D não pode ser aprovada e template inexistente é recusado", async () => {
    const fake = path.join(data, "app");
    const dir = path.join(fake, "template-library/templates/hamburguerias/smash-street");
    await mkdir(path.dirname(dir), { recursive: true });
    await cp(path.join(root, "template-library/templates/hamburguerias/smash-street"), dir, { recursive: true });
    const manifest = JSON.parse(await readFile(path.join(dir, "template.json"), "utf8"));
    manifest.license.category = "D";
    await writeFile(path.join(dir, "template.json"), JSON.stringify(manifest));
    await expect(decideTemplate("smash-street", "approved", "", fake)).rejects.toBeInstanceOf(TemplateDecisionError);
    await expect(decideTemplate("nao-existe", "approved", "", root)).rejects.toThrow(/não encontrado/);
    expect((await readDecisions()).items).toEqual({});
  });

  it("arquivo de decisões corrompido não aprova nada", async () => {
    await mkdir(path.join(data, "templates"), { recursive: true });
    await writeFile(path.join(data, "templates", "decisions.json"), '{"version":1,"items":{"artesanal":{"status":"approved","version":"1.0.0","at":"x","extra":1}}}');
    expect((await readDecisions()).items).toEqual({});
    await writeFile(path.join(data, "templates", "decisions.json"), "{não é json");
    expect((await loadDecidedLibrary(root)).templates.every((t) => t.manifest.status !== "approved")).toBe(true);
  });
});

describe("catálogo para a tela de modelos", () => {
  it("lista os cinco templates com prévias servidas pela API e sem caminhos do disco", async () => {
    const { templates, errors } = await templateCatalog(root);
    expect(errors).toEqual([]);
    expect(templates.map((t) => t.id)).toEqual(expect.arrayContaining(["smash-street", "gourmet-premium", "american-retro", "artesanal", "modern-minimal"]));
    for (const t of templates) {
      expect(t.previews.desktop).toMatch(new RegExp(`^/api/demos/templates/${t.id}/preview\\?kind=desktop`));
      expect(JSON.stringify(t)).not.toContain(root);
    }
  });

  it("a prévia só resolve ids da biblioteca e tipos conhecidos", async () => {
    expect(await templatePreviewFile("artesanal", "desktop", root)).toMatch(/previews[\\/]desktop\.webp$/);
    expect(await templatePreviewFile("artesanal", "../../template.json", root)).toBeNull();
    expect(await templatePreviewFile("../artesanal", "desktop", root)).toBeNull();
    expect(await templatePreviewFile("nao-existe", "desktop", root)).toBeNull();
  });
});
