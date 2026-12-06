import { randomUUID, createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { deserialize, serialize } from "node:v8";
import type { TextSource } from "../../ai/registry";
import { demoDataRoot } from "../codex-server";
import { normalizeWhatsappPhone } from "../whatsapp";
import { audit, HUMAN_REVIEW, openWriter, resolveImageEngine, summarize, V6GenerationError, type V6Progress, type V6Result } from "../v6/generator";
import { optimizeForWeb, type SiteAsset } from "../v6/images";
import { postprocessSite } from "../v6/postprocess";
import { imagePrompt, type V6Business, type V6HistoryItem } from "../v6/prompts";
import { QA_VIEWPORTS } from "../v6/qa-browser";
import { siteRefSchema, type VisualQa } from "../v6/schema";
import { sha256, sitesRoot, writeSite } from "../v6/store";
import { VISUAL_TARGET } from "../v6/visual-review";
import { copyPrompt, copySchema, renderSite, templateBrief, usedImages, V7_MAX_IMAGES } from "./build";
import { confirmedTexts, mergeCopy, NO_FACTS, type ConfirmedFacts, type RenderImage, type V7Content } from "./content";
import { readSample, type LoadedTemplate } from "./library";
import { loadDecidedLibrary } from "./decisions";
import { selectTemplate, type Selection, type TemplateUse } from "./select";

/**
 * Motor V7 (Sellora Demo Engine V7): monta a demo a partir de um template completo da biblioteca, personaliza com os
 * dados do lead de forma determinística e reaproveita do V6 o pós-processamento, o QA estático e em navegador, as
 * capturas, o armazenamento imutável, o ZIP e a publicação.
 *
 * Consumo: zero chamadas de IA no modo de texto "padrao" (textos do template com nome e cidade); uma chamada no modo
 * "ia" (só os campos do template, validados e com volta ao padrão campo a campo). Imagens: até `imageBudget` pelo
 * Codex, em ordem de prioridade das vagas usadas; as demais vagas usam a amostra licenciada do template.
 * Não há rodadas de correção de código: o template aprovado é a fonte de verdade; defeito nele se corrige na biblioteca.
 */

export const V7_DEFAULT_IMAGE_BUDGET = 3;

/** Imagens do Codex por demo V7: SELLORA_V7_IMAGES (0 a 12); padrão 3, o mesmo custo do V6. */
export function v7ImageBudget(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.SELLORA_V7_IMAGES);
  return Number.isInteger(value) && value >= 0 && value <= V7_MAX_IMAGES ? value : V7_DEFAULT_IMAGE_BUDGET;
}

export interface V7Request {
  business: V6Business;
  phone: string;
  /** Demos anteriores (títulos e textos): o QA recusa título ou trecho repetido. */
  history: V6HistoryItem[];
  /** Fatos confirmados pelo administrador (cardápio, horários, endereço, Instagram, faixa de preço). */
  facts?: ConfirmedFacts;
  /** Escolha explícita do administrador (prevalece sobre a seleção automática, com aviso se não estiver aprovado). */
  templateId?: string | null;
  /** "Outra direção visual": templates a evitar (ex.: o da versão anterior). */
  avoid?: string[];
  blocked?: string[];
  palette?: string | null;
  fonts?: string | null;
  /** "padrao": sem IA; "ia": uma chamada de texto com os campos do template. */
  copy?: "padrao" | "ia";
  adjustments?: string[];
  /** Imagens do Codex (0 a 12). Omitido: SELLORA_V7_IMAGES ou 3. */
  imageBudget?: number;
  /** Seções com conteúdo de exemplo rotulado (padrão: sim). */
  exampleContent?: boolean;
  text?: TextSource;
  /** Raiz onde está `template-library` (padrão: pasta do aplicativo). */
  root?: string;
}
export interface V7Result extends V6Result { selection: Pick<Selection, "ranked" | "warnings" | "segments">; template: { id: string; name: string; version: string } }

const V7_SYSTEM = "Você escreve textos curtos em português do Brasil para sites de demonstração montados a partir de templates aprovados. Só preenche os campos pedidos, respeita os limites de caracteres e nunca inventa fatos (preços, horários, endereço, prêmios, avaliações, anos de mercado). Responde só com JSON.";

const pick = <T extends { id: string }>(list: T[], wanted: string | null | undefined, seed: string): T =>
  list.find((item) => item.id === wanted) ?? list[parseInt(createHash("sha256").update(seed).digest("hex").slice(0, 8), 16) % list.length];

/** Uso recente de templates, lido dos sites gravados (site.json). Sites V6 não têm templateId e são ignorados. */
export async function templateHistory(root = sitesRoot()): Promise<TemplateUse[]> {
  const ids = await readdir(root).catch(() => [] as string[]);
  const out: TemplateUse[] = [];
  for (const id of ids) {
    const meta = await readFile(path.join(root, id, "meta", "site.json"), "utf8").then((raw) => JSON.parse(raw) as Record<string, unknown>).catch(() => null);
    if (meta && typeof meta.templateId === "string" && typeof meta.city === "string" && typeof meta.uf === "string") {
      out.push({ templateId: meta.templateId, segment: typeof meta.segment === "string" ? meta.segment : "", city: meta.city, uf: meta.uf, at: typeof meta.createdAt === "string" ? meta.createdAt : "" });
    }
  }
  return out;
}

interface SavedV7 { version: 1; templateId?: string; copy?: Record<string, string>; copyNote?: string; assets?: SiteAsset[]; calls: number }

export async function generateV7(jobId: string, request: V7Request, progress: V6Progress): Promise<V7Result> {
  const workspace = path.join(demoDataRoot(), "workspace", jobId);
  await mkdir(workspace, { recursive: true });
  const checkpointFile = path.join(workspace, "checkpoint-v7.bin");
  const loaded = await readFile(checkpointFile).then((data) => deserialize(data) as SavedV7).catch(() => null);
  const saved: SavedV7 = loaded?.version === 1 ? loaded : { version: 1, calls: 0 };
  const save = async () => { await writeFile(`${checkpointFile}.tmp`, serialize(saved)); await rename(`${checkpointFile}.tmp`, checkpointFile); };
  let images: Awaited<ReturnType<typeof resolveImageEngine>> | undefined;
  try {
    // 1 — cadastro e canal de contato real.
    progress.phase("V7 · Etapa 1: validando o cadastro");
    const business = request.business;
    if (!business.name.trim() || !business.city.trim() || !business.uf.trim()) throw new V6GenerationError("Cadastro sem nome, cidade ou UF: complete o lead antes de gerar a demo.", false);
    const hasPhone = !!normalizeWhatsappPhone(request.phone);
    const facts = request.facts ?? NO_FACTS;

    // 2 — seleção do template (determinística, com justificativa).
    progress.phase("V7 · Etapa 2: escolhendo o template na biblioteca");
    // Status decidido pelo dono (por versão): sem decisão, nenhum template entra na seleção automática.
    const library = await loadDecidedLibrary(request.root ?? process.cwd());
    const history = await templateHistory();
    const forced = saved.templateId ?? request.templateId ?? null;
    const selection = selectTemplate(library.templates.map((item) => item.manifest), business, facts, history, { forced, avoid: request.avoid, blocked: request.blocked });
    const chosen: LoadedTemplate | undefined = selection.chosen ? library.templates.find((item) => item.manifest.id === selection.chosen!.id) : undefined;
    if (!chosen) {
      const reasons = selection.ranked.slice(0, 4).map((item) => `${item.name}: ${item.excluded ?? "sem motivo"}`).join("; ");
      throw new V6GenerationError(`Nenhum template aprovado serve para este negócio (${selection.segments.join(", ")}). ${reasons ? `Motivos: ${reasons}. ` : ""}Aprove um template em Leads → Modelos, escolha um manualmente ou gere com o V6.`, false);
    }
    const { manifest } = chosen;
    saved.templateId = manifest.id;
    await save();
    progress.phase(`V7 · Etapa 2: template "${manifest.name}" v${manifest.version}${request.templateId ? " (escolha do administrador)" : ""}`);
    const palette = pick(manifest.palettes, request.palette, `${business.name}|${manifest.id}|paleta`);
    const fonts = pick(manifest.fonts, request.fonts, `${business.name}|${manifest.id}|fontes`);

    // 3 — textos: padrão do template (sem IA) ou uma chamada com só os campos do template.
    const mode = request.copy ?? "padrao";
    const v6Business = { name: business.name, city: business.city, uf: business.uf, segment: business.segment, category: business.category };
    if (!saved.copy) {
      if (mode === "ia") {
        progress.phase("V7 · Etapa 3: escrevendo os textos do template (1 chamada)");
        const budget = { calls: 0, visualCalls: 0, visualLimit: 0 };
        const writer = await openWriter(workspace, V7_SYSTEM, budget, request.text ?? { engine: "local" });
        const written = await writer.structured(copyPrompt(manifest, v6Business, facts, hasPhone, request.adjustments ?? []), copySchema(manifest), "medium").catch((error: unknown) => {
          saved.copyNote = `Texto da IA indisponível (${error instanceof Error ? error.message.slice(0, 160) : "erro"}); usados os textos padrão do template.`;
          return null;
        });
        saved.calls += budget.calls;
        const merged = mergeCopy(manifest, v6Business, written as Record<string, string> | null, hasPhone);
        saved.copy = merged.copy;
        if (merged.replaced.length && written) saved.copyNote = `Campos que voltaram ao texto padrão (fora do limite, com marcação ou prometendo WhatsApp sem telefone): ${merged.replaced.join(", ")}.`;
      } else {
        progress.phase("V7 · Etapa 3: textos padrão do template (sem IA)");
        saved.copy = mergeCopy(manifest, v6Business, null, hasPhone).copy;
      }
      await save();
    }

    // 4 — conteúdo e imagens: só as vagas que a página usa; Codex até o orçamento, amostra licenciada no resto.
    const sampleSize = async (sample: string) => {
      const { default: sharp } = await import("sharp");
      const meta = await sharp(await readSample(chosen, sample)).metadata();
      return { width: meta.width ?? 1200, height: meta.height ?? 1200 };
    };
    const renderImages: Record<string, RenderImage> = {};
    for (const image of manifest.images) renderImages[image.id] = { id: image.id, src: `assets/${image.id}.webp`, alt: image.alt, ...(await sampleSize(image.sample)) };
    const content: V7Content = { business: v6Business, facts, copy: saved.copy, palette, fonts, images: renderImages, hasPhone, exampleContent: request.exampleContent ?? true };
    const used = usedImages(chosen, renderSite(chosen, content));
    const brief = templateBrief(chosen, content, used);
    const budget = Math.max(0, Math.min(V7_MAX_IMAGES, request.imageBudget ?? v7ImageBudget()));
    if (!saved.assets) {
      const ordered = manifest.images.filter((image) => used.includes(image.id)).sort((a, b) => a.priority - b.priority);
      if (budget > 0) images = await resolveImageEngine(workspace);
      const assets: SiteAsset[] = [];
      let engineOk = images?.engine === "codex";
      for (const [index, image] of ordered.entries()) {
        let error: string | undefined;
        if (engineOk && index < budget) {
          try {
            progress.phase(`V7 · Etapa 4: Codex gerando a imagem ${index + 1} de ${Math.min(budget, ordered.length)} (${image.role})`);
            const spec = brief.images.find((item) => item.id === image.id)!;
            const raw = (await images!.codex!.imageBuffer(images!.thread!, imagePrompt(spec, brief))).buffer;
            const optimized = await optimizeForWeb(raw, index === 0, image.aspect);
            assets.push({ id: image.id, path: `assets/${image.id}.${optimized.extension}`, data: optimized.data, source: "codex", alt: image.alt, width: optimized.width, height: optimized.height });
            continue;
          } catch (failure) {
            error = failure instanceof Error ? failure.message : "falha na geração";
            if (/limite|cota|saldo/i.test(error)) engineOk = false;
          }
        } else if (budget === 0) error = "orçamento de imagens do Codex = 0";
        else if (index >= budget) error = `fora do orçamento de ${budget} imagem(ns) do Codex`;
        else error = `Codex indisponível (${images?.note ?? "sem gerador"})`;
        const data = await readSample(chosen, image.sample);
        const size = await sampleSize(image.sample);
        assets.push({ id: image.id, path: `assets/${image.id}.webp`, data, source: "sample", alt: image.alt, ...size, error: `${error}; amostra licenciada do template usada` });
      }
      saved.assets = assets;
      await save();
    }
    const assets = saved.assets;
    for (const asset of assets) renderImages[asset.id] = { id: asset.id, src: asset.path, alt: asset.alt, width: asset.width, height: asset.height };

    // 5 — renderização, pós-processamento do V6 e QA (estático + navegador real, 6 larguras).
    progress.phase("V7 · Etapa 5: montando o site e verificando (QA estático e navegador)");
    const code = renderSite(chosen, { ...content, images: renderImages });
    const final = postprocessSite({ code, business: v6Business, phone: request.phone, assets: new Map(assets.map((asset) => [asset.id, asset.path])) });
    const historyTexts = request.history.filter((item) => item.segment === business.segment).map((item) => ({ headline: item.headline, texts: item.texts }));
    const checked = await audit(final, brief, assets, historyTexts, workspace, progress, v6Business, confirmedTexts(facts));
    if (checked.critical.length) throw new V6GenerationError(`O template "${manifest.name}" não passou nas verificações obrigatórias com estes dados: ${checked.critical.slice(0, 4).join(" ")} Corrija o template na biblioteca (nada foi gravado).`, false);

    // 6 — gravação imutável no formato V6 (prévia, ZIP e publicação inalterados).
    progress.phase("V7 · Etapa 6: salvando código, imagens, capturas e relatório");
    const siteId = randomUUID();
    const files = new Map<string, Buffer>([["styles.css", Buffer.from(final.css, "utf8")]]);
    for (const page of final.pages) files.set(page.file, Buffer.from(page.html, "utf8"));
    if (final.js) files.set("script.js", Buffer.from(final.js, "utf8"));
    for (const asset of assets) files.set(asset.path, asset.data);
    const samples = assets.filter((asset) => asset.source === "sample");
    const visual: VisualQa = { status: "disabled", target: VISUAL_TARGET, initial: null, final: null, rounds: 0, criteria: [], problems: [], fixes: [], history: [], reason: "V7: a composição é a do template aprovado; a avaliação visual é humana na aprovação do template e da demo." };
    const review = [
      ...selection.warnings,
      ...(manifest.status !== "approved" ? [`Template "${manifest.name}" com status "${manifest.status}": use só para avaliação até o proprietário aprovar.`] : []),
      ...(samples.length ? [`${samples.length} imagem(ns) são amostras licenciadas do template (${samples.map((asset) => asset.id).join(", ")}), não fotos geradas para este negócio.`] : []),
      ...(saved.copyNote ? [saved.copyNote] : []),
      ...(!facts.menu.length && (request.exampleContent ?? true) ? ["Cardápio de exemplo, rotulado na página: troque pelos itens reais antes de aprovar para envio."] : []),
      ...HUMAN_REVIEW,
    ];
    const blocking = checked.blocking.filter((issue) => checked.fixable.includes(issue));
    const warnings = [...checked.warnings, ...final.notes, ...(checked.browserNote ? [checked.browserNote] : []), ...(!hasPhone ? ["Sem telefone válido: a demo não oferece WhatsApp nem ligação."] : [])];
    const needsReview = checked.fixable.length > 0 || manifest.status !== "approved" || selection.warnings.length > 0;
    const cap = (list: string[]) => list.slice(0, 30).map((issue) => issue.slice(0, 300));
    const qa = {
      status: needsReview ? "needs_review" as const : warnings.length ? "warnings" as const : "passed" as const,
      browser: checked.browser ? "executed" as const : "unavailable" as const,
      rounds: 0, issues: cap([...checked.fixable, ...warnings]), attempts: 1,
      fixable: cap(checked.fixable), blocking: cap(blocking), warnings: cap(warnings), review: cap(review), resolved: 0,
      pages: final.pages.map((page) => page.file), viewports: checked.browser ? QA_VIEWPORTS.map((v) => v.width) : [],
      imageFallback: false,
      originality: { compared: 0, partial: 0, nearest: null, notes: cap([`Originalidade por template: concorrente da mesma cidade e segmento não recebe o mesmo template (${selection.ranked.find((item) => item.id === manifest.id)?.reasons.join("; ") ?? ""}).`]) },
      visual,
    };
    const diagnostics = {
      generator: "v7", storageFormat: "v6",
      template: { id: manifest.id, version: manifest.version, name: manifest.name, status: manifest.status, license: manifest.license.category, palette: palette.id, fonts: fonts.id, forced: !!request.templateId },
      selection: { segments: selection.segments, ranked: selection.ranked, warnings: selection.warnings },
      text: { mode, calls: saved.calls, note: saved.copyNote ?? null },
      images: { budget, engine: images?.engine ?? "none", note: images?.note ?? null, files: assets.map((asset) => ({ id: asset.id, path: asset.path, source: asset.source, width: asset.width, height: asset.height, bytes: asset.data.length, sha256: sha256(asset.data), error: asset.error ?? null })) },
      facts: { menu: facts.menu.length, hours: facts.hours.length, address: !!facts.address, instagram: !!facts.instagram, priceTier: facts.priceTier },
      browser: { executed: checked.browser, note: checked.browserNote, checks: checked.checks },
    };
    const manifestFiles = await writeSite(siteId, files, {
      "brief.json": JSON.stringify(brief, null, 2),
      "qa.json": JSON.stringify({ ...qa, imageEngine: images?.engine ?? "none", imageNote: images?.note ?? null, checks: checked.checks, critical: [] }, null, 2),
      "diagnostics.json": JSON.stringify(diagnostics, null, 2),
      "site.json": JSON.stringify({ businessName: business.name, city: business.city, uf: business.uf, segment: business.segment, generator: "v7", storageFormat: "v6", templateId: manifest.id, templateVersion: manifest.version, textMode: mode, createdAt: new Date().toISOString() }, null, 2),
      ...checked.shots,
    });
    const site = siteRefSchema.parse({
      id: siteId, generator: "v6", title: `${manifest.name}: ${brief.direction.concept}`.slice(0, 120), createdAt: new Date().toISOString(), files: manifestFiles,
      images: assets.map((asset) => ({ id: asset.id, path: asset.path, source: asset.source, sha256: sha256(asset.data), alt: asset.alt })),
      preview: !!checked.shots["shot-1440.png"], summary: summarize(final.html, brief, business), qa,
      template: { engine: "v7", id: manifest.id, version: manifest.version, name: manifest.name, palette: palette.id, fonts: fonts.id, copy: mode, forced: !!request.templateId },
    });
    await rm(workspace, { recursive: true, force: true }).catch(() => {});
    return { site, message: brief.message, estimatedUsd: null, imageEngine: images?.engine ?? "fallback", selection: { ranked: selection.ranked, warnings: selection.warnings, segments: selection.segments }, template: { id: manifest.id, name: manifest.name, version: manifest.version } };
  } catch (error) {
    await save().catch(() => {});
    if (error instanceof V6GenerationError) throw error;
    // Falha depois das imagens: o checkpoint guarda textos e imagens; "Tentar novamente" não gasta Codex de novo.
    throw new V6GenerationError(`${error instanceof Error ? error.message : "Não foi possível gerar a demo V7."} As etapas concluídas ficaram salvas para retomar.`, true);
  } finally {
    images?.codex?.close();
  }
}
