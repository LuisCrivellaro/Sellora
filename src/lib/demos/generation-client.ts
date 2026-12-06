"use client";

import { useEffect, useSyncExternalStore } from "react";
import { z } from "zod";
import { applyGeneratedLeadDemo } from "../data/repository";
import { getDb } from "../data/store";
import { demoBusinessSchema, demoRevision } from "./model";
import { creationSignature, storedImageProviderSchema, demoTextProviderSchema, type CreativeReference, type DemoGenerationJob, type DemoGenerationStatus, type DemoImageProvider, type DemoTextProvider } from "./creation";
import { demoCreativeContent, withoutBusinessFields } from "./creative-review";
import { approvedConcepts } from "./concepts";
import { demoDesigns } from "./designs";
import { prepareDemoForSend } from "./send-preparation-client";
import { demoBaseSchema, type DemoBase } from "./v6/base";
import { factsFromLead } from "./v7/content";
import { cloudConfirmationSchema, textEngineSchema, type TextEngine } from "../ai/settings";

const queueItemSchema = z.object({
  leadId: z.string(), id: z.uuid(), status: z.enum(["queued", "running", "paused", "cancelled", "completed", "failed"]),
  resumeStatus: z.enum(["queued", "running"]).optional(),
  phase: z.string(), error: z.string().nullable(), expectedRevision: z.string().nullable(),
  expectedBusiness: z.string().optional(),
  /** Fixado ao entrar na fila: trocar a opção não altera um lote já em andamento. */
  textProvider: demoTextProviderSchema.optional(),
  imageProvider: storedImageProviderSchema.optional(),
  /** V6: a falha deixou etapas salvas; "Tentar novamente" reusa o mesmo id e retoma do checkpoint. */
  recoverable: z.boolean().optional(),
  prepareForSend: z.boolean().optional(),
  preparationSiteId: z.uuid().optional(),
  preparationRevision: z.string().optional(),
  preparationStatus: z.enum(["ready", "needs_review", "awaiting_publication"]).optional(),
  /** Modelo da biblioteca escolhido como ponto de partida (Fase 1E). */
  base: demoBaseSchema.optional(),
  /** Motor V7: template da biblioteca escolhido em Leads › Modelos. "padrao" não usa IA de texto. */
  template: z.object({ id: z.string().regex(/^[a-z][a-z0-9-]{2,40}$/), copy: z.enum(["padrao", "ia"]).default("padrao") }).optional(),
  /** Motor de texto fixado ao entrar na fila (Fase 1F). Ausente = local. */
  textEngine: textEngineSchema.optional(),
  /** Confirmação explícita do custo desta geração na nuvem. Cada nova tentativa exige outra. */
  cloud: cloudConfirmationSchema.optional(),
  /** Item da nuvem parado até o administrador confirmar o custo (ou escolher gerar localmente). */
  awaitingCost: z.boolean().optional(),
});
export type DemoQueueItem = z.infer<typeof queueItemSchema>;
interface GeneratorState { connection: DemoGenerationStatus | null; items: DemoQueueItem[]; textProvider: DemoTextProvider; imageProvider: DemoImageProvider; pausingIds: string[] }
const initialState: GeneratorState = { connection: null, items: [], textProvider: "claude", imageProvider: "codex", pausingIds: [] };
let state = initialState;
let loaded = false;
let pumping = false;
let processing: { id: string; done: Promise<unknown> } | undefined;
const listeners = new Set<() => void>();
const storageKey = "sellora-demo-generator-v1";
// v2: o padrão passou a ser Claude; preferências gravadas antes da troca não prevalecem.
const providerKey = "sellora-demo-text-provider-v2";
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function set(next: GeneratorState) {
  state = next;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state.items));
    window.localStorage.setItem(providerKey, state.textProvider);
    // Preferência antiga de imagem (Gemini/Codex) não existe mais: imagens são sempre do Codex.
    window.localStorage.removeItem("sellora-demo-image-provider");
  } catch { /* CRM reports its own storage failures */ }
  for (const listener of listeners) listener();
}

export function setDemoTextProvider(textProvider: DemoTextProvider) {
  set({ ...state, textProvider });
}

/**
 * V6: Claude escreve textos, design e código, então a conta Claude das demos precisa estar conectada. A imagem nunca
 * bloqueia (sem Codex entra a composição SVG gratuita, marcada para revisão).
 */
export function canGenerateDemos(snapshot: Pick<GeneratorState, "connection">): boolean {
  return textEngineOf(snapshot) === "cloud" ? !!snapshot.connection?.cloud?.ready : !!snapshot.connection?.claude?.available;
}

/** Motor escolhido em Configurações › Provedores de IA. Sem status carregado, local (nunca gasta por engano). */
export function textEngineOf(snapshot: Pick<GeneratorState, "connection">): TextEngine {
  return snapshot.connection?.cloud?.preferences.textEngine === "cloud" ? "cloud" : "local";
}

/** Item da nuvem sem confirmação não entra na fila: fica parado aguardando a confirmação do custo. */
function gateCloud(item: DemoQueueItem): DemoQueueItem {
  if (item.textEngine !== "cloud" || item.cloud || item.status !== "queued") return item;
  return { ...item, status: "paused", resumeStatus: "queued", awaitingCost: true, phase: "Aguardando confirmação do custo (nuvem)", error: null };
}

/** Confirma o custo das gerações na nuvem indicadas: cada uma pode gastar até o teto por geração atual. */
export function confirmCloudGenerations(ids: string[]) {
  const cloud = state.connection?.cloud;
  const maxUsd = cloud?.preferences.perGenerationCapUsd;
  if (!cloud?.ready || maxUsd == null) return;
  const confirmedAt = new Date().toISOString();
  set({ ...state, items: state.items.map((item) => ids.includes(item.id) && item.awaitingCost
    ? { ...item, awaitingCost: false, status: "queued", phase: "Na fila de geração (custo confirmado)", error: null, cloud: { id: crypto.randomUUID(), model: cloud.preferences.cloudModel, maxUsd, confirmedAt } } : item) });
  void pump();
}

/** Troca para o Claude Code local (assinatura) as gerações que aguardavam confirmação da nuvem. */
export function generateLocallyInstead(ids: string[]) {
  set({ ...state, items: state.items.map((item) => ids.includes(item.id) && item.awaitingCost
    ? { ...item, awaitingCost: false, textEngine: "local", cloud: undefined, status: "queued", phase: "Na fila de geração", error: null } : item) });
  void pump();
}

/** Desiste das gerações na nuvem não confirmadas (nada foi gasto nem enviado ao servidor). */
export function discardAwaitingCost(ids: string[]) {
  set({ ...state, items: state.items.map((item) => ids.includes(item.id) && item.awaitingCost
    ? { ...item, awaitingCost: false, status: "cancelled", phase: "Geração na nuvem não confirmada", error: null } : item) });
}
function update(id: string, changes: Partial<DemoQueueItem>) {
  set({ ...state, items: state.items.map((item) => item.id === id ? { ...item, ...changes } : item) });
}

export async function refreshDemoGenerator() {
  // Antes de carregar a fila, um set() regravaria a fila salva como vazia.
  if (!loaded) return;
  try {
    const response = await fetch("/api/demos/generator", { cache: "no-store" });
    const data = await response.json();
    set({ ...state, connection: response.ok ? data as DemoGenerationStatus : { available: false, connected: false, imageGeneration: false, message: data.error || "Gerador local indisponível." } });
  } catch { set({ ...state, connection: { available: false, connected: false, imageGeneration: false, message: "Não foi possível conectar ao gerador local." } }); }
}

function historyReferences(excludeLeadId?: string): CreativeReference[] {
  return getDb().leads.flatMap((lead) => {
    if (!lead.demo || lead.id === excludeLeadId) return [];
    const content = demoCreativeContent(lead.demo);
    const imageDescription = lead.demo.creation?.image.alt ?? (lead.demo.conceptId ? approvedConcepts[lead.demo.conceptId].media.alt : demoDesigns[lead.demo.business.segment].alt);
    const site = lead.demo.site;
    const signature = site ? site.summary.signature : lead.demo.creation ? creationSignature(lead.demo.creation) : `v${lead.demo.version}:${lead.demo.design?.layout ?? lead.demo.conceptId ?? "original"}`;
    return [{ segment: lead.demo.business.segment, signature, photoOrigin: content.photoOrigin, imageDescription: site?.images[0]?.alt ?? imageDescription,
      texts: content.texts.slice(0, 20).map((text) => withoutBusinessFields(text, lead.demo!.business)), message: withoutBusinessFields(content.message, lead.demo.business),
      ...(site ? { style: { fonts: site.summary.fonts, palette: site.summary.palette, sections: site.summary.sections, hero: site.summary.hero, headline: withoutBusinessFields(site.summary.headline, lead.demo.business).slice(0, 200), ...(site.summary.identity ? { identity: site.summary.identity } : {}) } } : {}) }];
  });
}

async function run(item: DemoQueueItem) {
  const lead = getDb().leads.find((lead) => lead.id === item.leadId);
  if (!lead) throw new Error("O lead foi removido da fila.");
  if (item.preparationRevision) return finishPreparation(item);
  let job: DemoGenerationJob;
  if (item.status === "running") {
    const resumed = await fetch(`/api/demos/jobs/${item.id}`, { method: "PATCH" });
    if (resumed.status === 429) { await delay(1500); return false; }
    if (!resumed.ok) throw new Error("Não foi possível retomar a geração.");
    const response = await fetch(`/api/demos/jobs/${item.id}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Geração interrompida. Tente novamente.");
    job = data.job;
  } else {
    const business = item.expectedBusiness ? demoBusinessSchema.parse(JSON.parse(item.expectedBusiness)) : lead.demo?.business ?? demoBusinessSchema.parse(lead);
    const publicContext = demoBusinessSchema.omit({ phone: true }).parse(business);
    // Pedidos de ajuste pendentes: a nova versão parte da anterior, que deixa de contar como repetição a evitar.
    const adjustments = (lead.demo?.adjustments ?? []).map((adjustment) => adjustment.text);
    const site = lead.demo?.site;
    const previous = adjustments.length && site && lead.demo ? {
      headline: withoutBusinessFields(site.summary.headline, lead.demo.business).slice(0, 200), hero: site.summary.hero.slice(0, 200),
      fonts: site.summary.fonts, palette: site.summary.palette, sections: site.summary.sections, ...(site.summary.pages ? { pages: site.summary.pages } : {}),
    } : null;
    const history = historyReferences(adjustments.length ? lead.id : undefined);
    if (history.length > 500) throw new Error("O histórico ultrapassa 500 demos. A comparação completa precisa ser ampliada antes desta geração.");
    if (!item.expectedBusiness) {
      item = { ...item, expectedRevision: demoRevision(lead.demo), expectedBusiness: JSON.stringify(business) };
      update(item.id, { expectedRevision: item.expectedRevision, expectedBusiness: item.expectedBusiness });
    }
    const response = await fetch("/api/demos/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id, business: publicContext, history, textProvider: "claude", imageProvider: "codex", phone: business.phone ?? "", leadId: item.leadId, adjustments, previous, ...(item.template ? { generator: "v7", v7: { templateId: item.template.id, copy: item.template.copy, exampleContent: true, facts: factsFromLead(lead) } } : { generator: "v6", ...(item.base ? { base: item.base } : {}) }), textEngine: item.textEngine ?? "local", ...(item.cloud ? { cloud: item.cloud } : {}) }) });
    if (response.status === 429) { await delay(3000); return false; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Não foi possível iniciar a geração.");
    job = data.job;
    if (isStopped(item.id)) {
      const paused = await fetch(`/api/demos/jobs/${item.id}`, { method: "DELETE" });
      if (!paused.ok) throw new Error("Não foi possível interromper a geração. Tente pausar novamente.");
      const data = await paused.json();
      if (data.job && !isCancelled(item.id)) update(item.id, { resumeStatus: "running" });
      return false;
    }
    update(item.id, { status: "running", expectedRevision: item.expectedRevision, expectedBusiness: item.expectedBusiness, phase: job.phase });
  }
  let failures = 0;
  while (job.status === "running") {
    if (isStopped(item.id)) return false;
    update(item.id, { phase: job.phase });
    await delay(1500);
    try {
      const response = await fetch(`/api/demos/jobs/${item.id}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Conexão interrompida.");
      job = (await response.json()).job;
      failures = 0;
    } catch {
      failures += 1;
      if (failures >= 10) throw new Error("Conexão interrompida durante a geração. Reabra o app para retomar a consulta.");
    }
  }
  if (isStopped(item.id)) return false;
  if (job.status === "paused") {
    update(item.id, { status: "paused", resumeStatus: "running", phase: "Geração pausada", error: null });
    return false;
  }
  if (job.status === "cancelled") { update(item.id, { status: "cancelled", phase: "Geração cancelada", error: null }); return false; }
  if (job.status !== "completed" || !job.result) {
    if (job.status === "failed") update(item.id, { recoverable: !!job.recoverable });
    throw new Error(job.error || "A geração não foi concluída.");
  }
  const latest = getDb().leads.find((lead) => lead.id === item.leadId);
  if (!latest || JSON.stringify(latest.demo?.business ?? demoBusinessSchema.parse(latest)) !== item.expectedBusiness) throw new Error("Os dados do negócio mudaram durante a geração. Gere novamente com o cadastro atual.");
  const demo = applyGeneratedLeadDemo(item.leadId, job.result, item.expectedRevision);
  if (item.prepareForSend) {
    item = { ...item, preparationSiteId: demo.site?.id, preparationRevision: demoRevision(demo)! };
    update(item.id, { preparationSiteId: item.preparationSiteId, preparationRevision: item.preparationRevision });
    return finishPreparation(item);
  }
  update(item.id, { status: "completed", phase: "Demo pronta para revisão", error: null });
  return true;
}

async function finishPreparation(item: DemoQueueItem) {
  update(item.id, { status: "running", phase: "Revisando demo e mensagem" });
  const outcome = await prepareDemoForSend(item.leadId, item.preparationRevision!, { stopped: () => isStopped(item.id), phase: (phase) => update(item.id, { phase }), checkpoint: (preparationRevision) => update(item.id, { preparationRevision }) });
  if (!outcome || isStopped(item.id)) return false;
  update(item.id, { status: "completed", preparationStatus: outcome.status, phase: outcome.status === "ready" ? "Revisão e publicação concluídas" : outcome.message, error: null });
  return true;
}

/** Retoma só a preparação da demo salva; nunca dispara uma nova geração. */
export function retryDemoPreparation(leadId: string) {
  initialize();
  const item = state.items.find((item) => item.leadId === leadId && item.prepareForSend && item.preparationRevision && ["completed", "failed", "cancelled"].includes(item.status));
  if (!item || state.pausingIds.includes(item.id)) return;
  update(item.id, { status: "running", phase: "Retomando preparação da demo salva", error: null });
  void pump();
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    let item = state.items.find((item) => item.status === "queued" || item.status === "running");
    while (item) {
      const operation = run(item);
      processing = { id: item.id, done: operation };
      try { await operation; }
      catch (error) {
        // Na nuvem, a confirmação vale para uma tentativa: tentar de novo pede outra confirmação de custo.
        if (!isStopped(item.id)) update(item.id, { status: "failed", phase: item.preparationRevision ? "Preparação pendente; demo preservada" : "Geração pendente", error: error instanceof Error ? error.message : "Falha na geração.", ...(item.textEngine === "cloud" && !item.preparationRevision ? { cloud: undefined } : {}) });
      }
      finally { processing = undefined; }
      item = state.items.find((item) => item.status === "queued" || item.status === "running");
    }
  } finally { pumping = false; }
}

export function enqueueDemoGeneration(leadIds: string[], options: { start?: boolean; prepareForSend?: boolean; base?: DemoBase; template?: { id: string; copy: "padrao" | "ia" } } = {}) {
  // V7 com textos padrão não chama IA de texto: fica sempre local (sem custo de nuvem a confirmar).
  const withBase = (item: DemoQueueItem): DemoQueueItem => (options.template
    ? { ...item, template: options.template, ...(options.template.copy === "padrao" ? { textEngine: "local" as const } : {}) }
    : options.base ? { ...item, base: options.base } : item);
  initialize();
  if (options.start === false) {
    const valid = new Set(getDb().leads.filter((lead) => lead.stage !== "ganho" && lead.stage !== "perdido" && lead.demo?.status !== "rejected").map((lead) => lead.id));
    const ids = [...new Set(leadIds)].filter((id) => valid.has(id) && !state.items.some((item) => item.leadId === id && ["queued", "running", "paused"].includes(item.status)));
    const additions: DemoQueueItem[] = ids.map((leadId) => {
      const saved = state.items.find((item) => item.leadId === leadId && item.status === "failed" && item.recoverable);
      return saved ? { ...saved, prepareForSend: options.prepareForSend ?? saved.prepareForSend, status: "paused", resumeStatus: "queued", phase: "Etapas salvas; aguardando início manual", error: null }
        : withBase({ leadId, id: crypto.randomUUID(), status: "paused", resumeStatus: "queued", phase: "Aguardando início manual", error: null, expectedRevision: null, textProvider: state.textProvider, imageProvider: state.imageProvider, textEngine: textEngineOf(state), prepareForSend: options.prepareForSend });
    });
    set({ ...state, items: [...state.items.filter((item) => !ids.includes(item.leadId)), ...additions] });
    return;
  }
  const stoppingLeads = new Set(state.items.filter((item) => state.pausingIds.includes(item.id)).map((item) => item.leadId));
  const ids = [...new Set(leadIds)].filter((id) => !stoppingLeads.has(id));
  const pending = state.items.filter((item) => !ids.includes(item.leadId) || item.status === "queued" || item.status === "running");
  const active = new Set(pending.filter((item) => item.status === "queued" || item.status === "running").map((item) => item.leadId));
  const additions: DemoQueueItem[] = ids.filter((id) => !active.has(id)).map((leadId) => {
    const paused = state.items.find((item) => item.leadId === leadId && item.status === "paused");
    if (paused) return { ...paused, prepareForSend: options.prepareForSend ?? paused.prepareForSend, id: paused.resumeStatus === "running" || paused.recoverable ? paused.id : crypto.randomUUID(), status: paused.recoverable ? "queued" : paused.resumeStatus ?? "queued", phase: "Retomando geração solicitada", error: null };
    // Falha recuperável do V6: o mesmo id retoma do checkpoint no servidor (não refaz briefing, código nem imagem).
    const failed = state.items.find((item) => item.leadId === leadId && item.status === "failed" && item.recoverable);
    return failed ? { ...failed, prepareForSend: options.prepareForSend ?? failed.prepareForSend, status: "queued" as const, phase: "Retomando das etapas salvas", error: null, recoverable: false }
      : withBase({ leadId, id: crypto.randomUUID(), status: "queued", phase: "Na fila de geração", error: null, expectedRevision: null, textProvider: state.textProvider, imageProvider: state.imageProvider, textEngine: textEngineOf(state), prepareForSend: options.prepareForSend });
  }).map(gateCloud);
  set({ ...state, items: [...pending, ...additions] });
  void pump();
}

function isCancelled(id: string) { return state.items.find((item) => item.id === id)?.status === "cancelled"; }
function isStopped(id: string) { const item = state.items.find((item) => item.id === id); return !item || item.status === "paused" || item.status === "cancelled"; }

export async function pauseDemoGeneration(leadIds?: string[]) {
  const active = state.items.filter((item) => (!leadIds || leadIds.includes(item.leadId)) && !state.pausingIds.includes(item.id) && (item.status === "queued" || item.status === "running" || (item.status === "paused" && item.error)));
  const ids = active.map((item) => item.id);
  set({ ...state, pausingIds: [...state.pausingIds, ...ids], items: state.items.map((item) => active.includes(item)
    ? { ...item, status: "paused", resumeStatus: "queued", phase: "Geração pausada", error: null } : item) });
  try {
    await Promise.all(active.map(async (item) => {
      if (item.preparationRevision) { update(item.id, { resumeStatus: "running" }); return; }
      const response = await fetch(`/api/demos/jobs/${item.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Não foi possível confirmar a pausa. Tente pausar novamente.");
      const data = await response.json();
      if (data.job) update(item.id, { resumeStatus: "running" });
    }));
    if (processing && ids.includes(processing.id)) await processing.done.catch(() => {});
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao pausar a geração.";
    for (const item of active) update(item.id, { error: message });
  } finally { set({ ...state, pausingIds: state.pausingIds.filter((id) => !ids.includes(id)) }); }
}

export function resumeDemoGeneration(leadIds?: string[]) {
  enqueueDemoGeneration(state.items.filter((item) => item.status === "paused" && (!leadIds || leadIds.includes(item.leadId))).map((item) => item.leadId));
}

export async function cancelDemoGeneration(leadIds?: string[]) {
  await pauseDemoGeneration(leadIds);
  const items = state.items.filter((item) => item.status === "paused" && (!leadIds || leadIds.includes(item.leadId)));
  for (const item of items) {
    try {
      if (item.preparationRevision) { update(item.id, { status: "cancelled", phase: "Preparação cancelada; demo preservada", error: null }); continue; }
      const response = await fetch(`/api/demos/jobs/${item.id}?action=cancel`, { method: "DELETE" });
      if (!response.ok) throw new Error("Não foi possível cancelar esta geração.");
      update(item.id, { status: "cancelled", phase: "Geração cancelada", error: null });
    } catch (error) { update(item.id, { error: error instanceof Error ? error.message : "Falha ao cancelar." }); }
  }
}

function initialize() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  // Lida antes de qualquer set(), que regrava a preferência.
  try {
    const provider = demoTextProviderSchema.safeParse(window.localStorage.getItem(providerKey));
    if (provider.success) state = { ...state, textProvider: provider.data };
  } catch { /* default provider */ }
  try {
    const parsed = z.array(queueItemSchema).safeParse(JSON.parse(window.localStorage.getItem(storageKey) || "[]"));
    if (parsed.success) set({ ...state, items: parsed.data.map((item) => item.status === "queued" || item.status === "running"
      ? { ...item, status: "paused", resumeStatus: item.status, phase: "Aguardando solicitação do administrador" } : item) });
  } catch { /* start with an empty generator queue */ }
  void refreshDemoGenerator();
}

let storedQueue: { raw: string | null; items: DemoQueueItem[] } = { raw: null, items: [] };
const noItems: DemoQueueItem[] = [];
function readStoredQueue(): DemoQueueItem[] {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(storageKey); } catch { return storedQueue.items; }
  if (raw === storedQueue.raw) return storedQueue.items;
  let items: DemoQueueItem[] = [];
  try { const parsed = z.array(queueItemSchema).safeParse(JSON.parse(raw || "[]")); if (parsed.success) items = parsed.data; } catch { /* fila ilegível: sem itens */ }
  storedQueue = { raw, items };
  return items;
}

/** Itens da fila sem inicializar o gerador (sem rede, sem pausar nada): usado pelos avisos do cabeçalho. */
export function useDemoQueueItems(): DemoQueueItem[] {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => (loaded ? state.items : readStoredQueue()), () => noItems);
}

export function useDemoGenerator() {
  const snapshot = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => state, () => initialState);
  useEffect(initialize, []);
  return snapshot;
}
