import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { templateManifestSchema, type TemplateManifest } from "./manifest";
import { parseTemplate } from "./render";

/**
 * Biblioteca de templates V7 no disco: `template-library/templates/<grupo>/<slug>/`.
 * Os arquivos do template são a base imutável: a geração lê, renderiza numa cópia em memória e grava o resultado
 * como um site novo do armazenamento V6 (`<dados>/sites/<id>`), nunca dentro da biblioteca.
 * Empacotada no Windows junto com as skills (desktop/build.mjs).
 */
export const TEMPLATE_LIBRARY_DIR = "template-library";
export const TEMPLATE_FILES = ["index.html", "styles.css", "script.js"] as const;

export interface LoadedTemplate {
  manifest: TemplateManifest;
  group: string;
  /** Pasta absoluta do template. */
  dir: string;
  files: { html: string; css: string; js: string };
}
export interface LibraryLoad { templates: LoadedTemplate[]; errors: { path: string; message: string }[] }

const dirs = async (where: string) => (await readdir(where, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9-]*$/.test(entry.name)).map((entry) => entry.name).sort();

export function libraryRoot(root = process.cwd()) { return path.join(/*turbopackIgnore: true*/ root, TEMPLATE_LIBRARY_DIR); }

/** Lê e valida um template. Erro de manifesto, arquivo ausente ou marcador quebrado = template recusado (com motivo). */
export async function loadTemplateDir(dir: string, group: string): Promise<LoadedTemplate> {
  const raw = await readFile(path.join(/*turbopackIgnore: true*/ dir, "template.json"), "utf8").catch(() => { throw new Error("template.json ausente"); });
  let json: unknown;
  try { json = JSON.parse(raw); } catch { throw new Error("template.json não é JSON válido"); }
  const parsed = templateManifestSchema.safeParse(json);
  if (!parsed.success) throw new Error(`manifesto inválido: ${parsed.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`).join("; ")}`);
  const manifest = parsed.data;
  if (manifest.id !== path.basename(dir)) throw new Error(`o id "${manifest.id}" precisa ser igual ao nome da pasta`);
  const [html, css, js] = await Promise.all(TEMPLATE_FILES.map((file) => readFile(path.join(/*turbopackIgnore: true*/ dir, file), "utf8").catch(() => (file === "script.js" ? "" : null))));
  if (html === null || css === null) throw new Error("index.html e styles.css são obrigatórios");
  parseTemplate(html, `${manifest.id}/index.html`);
  parseTemplate(css, `${manifest.id}/styles.css`);
  if (/\{\{\s*[a-z]|<!--@/.test(js ?? "")) throw new Error("script.js não pode ter marcadores (é servido como está)");
  return { manifest, group, dir, files: { html, css, js: js ?? "" } };
}

export async function loadLibrary(root = process.cwd()): Promise<LibraryLoad> {
  const base = path.join(/*turbopackIgnore: true*/ libraryRoot(root), "templates");
  const out: LibraryLoad = { templates: [], errors: [] };
  for (const group of await dirs(base)) {
    for (const slug of await dirs(path.join(/*turbopackIgnore: true*/ base, group))) {
      const dir = path.join(/*turbopackIgnore: true*/ base, group, slug);
      try { out.templates.push(await loadTemplateDir(dir, group)); }
      catch (error) { out.errors.push({ path: `${group}/${slug}`, message: error instanceof Error ? error.message : String(error) }); }
    }
  }
  const ids = new Set<string>();
  for (const template of out.templates) {
    if (ids.has(template.manifest.id)) out.errors.push({ path: `${template.group}/${template.manifest.id}`, message: "id repetido na biblioteca" });
    ids.add(template.manifest.id);
  }
  return out;
}

export async function findTemplate(id: string, root = process.cwd()): Promise<LoadedTemplate | null> {
  const { templates } = await loadLibrary(root);
  return templates.find((template) => template.manifest.id === id) ?? null;
}

/** Foto de amostra (licenciada) de uma vaga de imagem, lida da pasta do template. */
export async function readSample(template: LoadedTemplate, sample: string): Promise<Buffer> {
  const file = path.resolve(/*turbopackIgnore: true*/ template.dir, sample);
  if (!file.startsWith(path.resolve(template.dir) + path.sep)) throw new Error("caminho de amostra fora do template");
  return readFile(file);
}
