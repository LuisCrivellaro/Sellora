import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { staticQa } from "../v6/qa-static";
import { browserQa, findBrowser } from "../v6/qa-browser";
import { confirmedTexts, renderContext } from "./content";
import { loadLibrary } from "./library";
import { FULL_FACTS, previewSite, writePreview, type PreviewOptions } from "./preview";
import { templatePaths } from "./render";

/**
 * Cada template da biblioteca é renderizado com conteúdo fictício nas variações que mudam a página
 * (sem dados e sem telefone; com todos os fatos confirmados; cada paleta e cada par de fontes) e passa pelo
 * mesmo QA estático do V6 que a geração real usa. Template que não passa não pode ser aprovado.
 */
const root = path.resolve(__dirname, "../../../..");
const library = await loadLibrary(root);

const VARIANTS: [string, PreviewOptions][] = [
  ["sem dados e sem telefone", { phone: null }],
  ["sem cardápio de exemplo", { exampleContent: false }],
  ["com todos os fatos confirmados", { facts: FULL_FACTS }],
  ["nome longo", { business: { name: "Hamburgueria do Bairro Artesanal & Grill", city: "São José dos Campos", uf: "SP", segment: "restaurantes", category: "Hamburgueria" } }],
];

describe("biblioteca de templates V7", () => {
  it("carrega sem erros, com ids únicos e pelo menos os cinco de hamburgueria", () => {
    expect(library.errors).toEqual([]);
    const ids = library.templates.map((template) => template.manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(["smash-street", "gourmet-premium", "american-retro", "artesanal", "modern-minimal"]));
  });

  for (const template of library.templates) {
    describe(template.manifest.id, () => {
      it("usa só caminhos que o contexto de renderização oferece", async () => {
        const site = await previewSite(template, { facts: FULL_FACTS });
        const scope = { ...renderContext(template.manifest, site.content), show: {}, loop: {}, item: {}, line: {} } as Record<string, unknown>;
        for (const file of [template.files.html, template.files.css]) {
          for (const used of templatePaths(file)) expect(Object.keys(scope), `${template.manifest.id}: ${used}`).toContain(used.split(".")[0]);
        }
      });

      it("tem amostra para cada vaga de imagem e todas as seções do manifesto no HTML", async () => {
        for (const image of template.manifest.images) expect(existsSync(path.join(template.dir, image.sample)), image.sample).toBe(true);
        for (const section of template.manifest.sections) expect(template.files.html).toContain(`id="${section.id}"`);
      });

      for (const [label, options] of VARIANTS) {
        it(`passa no QA estático do V6: ${label}`, async () => {
          const site = await previewSite(template, options);
          const qa = staticQa({ html: site.processed.html, css: site.processed.css, js: site.processed.js, pages: site.processed.pages }, site.brief, site.assets, [], { ...site.content.business, confirmed: confirmedTexts(site.content.facts) });
          expect(qa.critical).toEqual([]);
          expect(qa.fixable).toEqual([]);
          if (options.phone === null) {
            expect(site.processed.html).not.toMatch(/wa\.me|WhatsApp/i);
          }
          if (options.facts) for (const item of options.facts.menu) expect(site.processed.html).toContain(item.price!);
        });
      }

      it("passa no QA estático em todas as paletas e pares de fontes", async () => {
        for (const palette of template.manifest.palettes) for (const fonts of template.manifest.fonts) {
          const site = await previewSite(template, { palette: palette.id, fonts: fonts.id });
          const qa = staticQa({ html: site.processed.html, css: site.processed.css, js: site.processed.js, pages: site.processed.pages }, site.brief, site.assets, [], site.content.business);
          expect([...qa.critical, ...qa.fixable], `${palette.id} + ${fonts.id}`).toEqual([]);
        }
      });
    });
  }
});

// Auditoria em navegador real (Edge/Chrome/Chromium): rode com SELLORA_V7_BROWSER=1. Grava as capturas em
// `<template>/previews/` quando SELLORA_V7_PREVIEWS=1 (é assim que as prévias da biblioteca são atualizadas).
const live = process.env.SELLORA_V7_BROWSER === "1";
describe.skipIf(!live)("biblioteca de templates V7 em navegador", () => {
  for (const template of library.templates) {
    it(`${template.manifest.id}: sem bloqueios em 1440/1280/1024/768/390/360`, async () => {
      expect(await findBrowser()).not.toBeNull();
      const dir = await mkdtemp(path.join(os.tmpdir(), `sellora-v7-${template.manifest.id}-`));
      try {
        for (const [label, options] of [["sem dados", { phone: null }], ["completo", { facts: FULL_FACTS }]] as const) {
          const site = await previewSite(template, options);
          const out = path.join(dir, label.replace(/\s/g, "-"));
          await writePreview(site, out);
          const qa = await browserQa(out, { fonts: [site.content.fonts.display, site.content.fonts.body] });
          expect(qa.executed, qa.reason).toBe(true);
          expect(qa.blocking, label).toEqual([]);
          expect(qa.fixable, label).toEqual([]);
          if (label === "completo" && process.env.SELLORA_V7_PREVIEWS === "1") {
            const { default: sharp } = await import("sharp");
            const target = path.join(template.dir, "previews");
            const { mkdir } = await import("node:fs/promises");
            await mkdir(target, { recursive: true });
            await sharp(qa.shots["shot-1440.png"]).resize({ width: 1440 }).webp({ quality: 78 }).toFile(path.join(target, "desktop.webp"));
            await sharp(qa.shots["shot-390.png"]).webp({ quality: 78 }).toFile(path.join(target, "mobile.webp"));
            if (qa.shots["shot-1440-full.png"]) await sharp(qa.shots["shot-1440-full.png"]).resize({ width: 720 }).webp({ quality: 72 }).toFile(path.join(target, "full.webp"));
          }
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }, 300_000);
  }
});
