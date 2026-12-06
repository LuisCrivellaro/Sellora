import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { APP_PACKAGE_VERSION } from "../version";
import { z } from "zod";
import { demoDataRoot } from "../demos/codex-server";
import { CLAUDE_DEMO_MODEL } from "../demos/claude-server";
import { ALL_SEGMENTS_ID, PROSPECT_SEGMENTS } from "../prospecting/catalog";
import { liveProspectJobIds } from "../prospecting/jobs";
import { readProspectRuns } from "../prospecting/run-log";
import { liveOperationIds } from "../publishing/service";
import { listPublications } from "../publishing/store";

/**
 * Sellora Agent Bridge (lado Sellora). Lê só execuções reais e descreve o que está acontecendo, sem agentes fictícios:
 * - Gerador de Demos: jobs gravados em <dados>/jobs/*.json (um por vez);
 * - Revisor: acompanha as etapas de QA desses mesmos jobs, sem processo ou cobrança duplicada;
 * - Prospecção: pesquisas OpenStreetMap + verificação HTTP + regras (sem IA generativa), resumidas em
 *   <dados>/prospect-runs/*.json e na fila em memória do servidor.
 */
export type AgentStatus = "paused" | "queued" | "running" | "waiting_approval" | "completed" | "failed" | "cancelled" | "offline" | "idle";

const jobSchema = z.object({
  id: z.uuid(), businessKey: z.string(), status: z.enum(["running", "paused", "cancelled", "completed", "failed"]), phase: z.string(),
  error: z.string().nullable().optional(), textProvider: z.enum(["claude", "codex"]).optional(), imageProvider: z.string().optional(),
  generator: z.enum(["v5", "v6", "v7"]).optional(), leadId: z.string().optional(), startedAt: z.string().optional(), finishedAt: z.string().optional(),
  events: z.array(z.object({ at: z.string(), phase: z.string() })).optional(),
  result: z.object({ site: z.object({ id: z.string() }).loose().optional() }).loose().nullable().optional(),
}).loose();
export type BridgeJob = z.infer<typeof jobSchema>;

export type AgentId = "gerador-de-demos" | "prospeccao" | "coolify-deploy" | "revisor-de-demos";

export interface AgentRun {
  agentId: AgentId; runId: string; status: AgentStatus; task: string; business: string; runtime: string; generator: string;
  startedAt: string | null; updatedAt: string | null; finishedAt: string | null; error: string | null;
  events: { at: string; phase: string }[]; siteId: string | null; leadId: string | null;
  /** Etapa visual de uma execução ativa: "deploying" = deploy em andamento no Coolify; nos demais, "working". */
  stage?: "working" | "deploying";
  /** Endereço público confirmado (só publicações verificadas). */
  url?: string | null;
  review?: { status: string; issues: string[] };
}
/** Estado visual derivado só de execuções reais: success dura alguns minutos após a conclusão; error fica até a próxima execução. */
export type AgentVisualState = "idle" | "working" | "deploying" | "success" | "error";
export interface AgentRecord {
  id: AgentId; name: string; type: "worker"; role: string; runtime: string; status: AgentStatus; visual: AgentVisualState;
  currentRun: AgentRun | null; lastRun: AgentRun | null; recent: AgentRun[];
}

const businessName = (key: string) => { try { return String(JSON.parse(key).name ?? "Estabelecimento"); } catch { return "Estabelecimento"; } };

/** Jobs gravados, do mais recente ao mais antigo. Um job "running" de um processo que já morreu não aparece como ativo. */
export async function readJobs(limit = 40, liveIds: Set<string> = new Set(), includeReviews = false): Promise<AgentRun[]> {
  const dir = path.join(demoDataRoot(), "jobs");
  const runs: AgentRun[] = [];
  for (const file of await readdir(dir).catch(() => [])) {
    if (!file.endsWith(".json")) continue;
    try {
      const job = jobSchema.parse(JSON.parse(await readFile(path.join(dir, file), "utf8")));
      const events = (job.events ?? []).slice(-20);
      const running = job.status === "running";
      runs.push({
        agentId: "gerador-de-demos", runId: job.id,
        status: running ? (liveIds.has(job.id) ? "running" : "cancelled") : job.status === "completed" ? "waiting_approval" : job.status === "paused" ? "paused" : job.status === "cancelled" ? "cancelled" : "failed",
        task: running && !liveIds.has(job.id) ? "Interrompido (o aplicativo foi fechado durante a geração)" : job.phase,
        business: businessName(job.businessKey), runtime: job.textProvider === "codex" ? "codex-app-server" : "claude-code",
        generator: job.generator ?? "v5", startedAt: job.startedAt ?? events[0]?.at ?? null, updatedAt: events.at(-1)?.at ?? job.finishedAt ?? null,
        finishedAt: job.finishedAt ?? null, error: job.error ?? null, events, siteId: job.result?.site?.id ?? null, leadId: job.leadId ?? null,
      });
      if (includeReviews) {
        const review = reviewRunFor(job, runs.at(-1)!);
        if (review) runs.push(review);
      }
    } catch { /* arquivo de outra versão: não é evidência de execução */ }
  }
  return runs.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")).slice(0, limit * (includeReviews ? 2 : 1));
}

const isReviewPhase = (phase: string) => /^Etapa (?:7|8|9|10)(?:b)?\s*:/i.test(phase);
const qaReportSchema = z.object({ status: z.string(), issues: z.array(z.string()).default([]) }).loose();

/** Projeção do QA que já existe no job V6, sem novo processo ou nova chamada de IA. */
function reviewRunFor(job: BridgeJob, source: AgentRun): AgentRun | null {
  if (job.generator !== "v6") return null;
  const reviewEvents = (job.events ?? []).filter((event) => isReviewPhase(event.phase));
  const report = qaReportSchema.safeParse(job.result?.site?.qa);
  if (!reviewEvents.length && !isReviewPhase(job.phase) && !report.success) return null;
  const inReview = source.status === "running" && isReviewPhase(job.phase);
  const status: AgentStatus = source.status === "running" ? inReview ? "running" : "queued"
    : source.status === "waiting_approval" && report.success && report.data.status === "passed" ? "completed" : source.status;
  const task = inReview ? job.phase : status === "waiting_approval" || status === "completed"
    ? report.success ? `QA ${report.data.status === "passed" ? "concluído" : "com pendências"}: ${report.data.issues.length} pendência(s). Confira a demo e a aprovação na Sellora.` : "QA encerrado; confira o relatório antes de aprovar."
    : status === "queued" ? "Aguardando a geração entregar o relatório de QA" : source.task;
  return { ...source, agentId: "revisor-de-demos", runId: `${job.id}:review`, runtime: "sellora-qa", status, task,
    startedAt: reviewEvents[0]?.at ?? source.finishedAt, events: reviewEvents.slice(-20),
    ...(report.success ? { review: { status: report.data.status, issues: report.data.issues } } : {}) };
}

/** Ids dos jobs ativos neste processo (o mapa em memória do gerador). */
export function liveJobIds(): Set<string> {
  const jobs = (globalThis as typeof globalThis & { selloraDemoJobs?: Map<string, { status: string }> }).selloraDemoJobs;
  return new Set([...(jobs?.entries() ?? [])].filter(([, job]) => job.status === "running").map(([id]) => id));
}

const segmentLabel = (id: string) => id === ALL_SEGMENTS_ID ? "todos os segmentos" : PROSPECT_SEGMENTS.find((segment) => segment.id === id)?.label ?? id;

/** Pesquisas da Prospecção como execuções do agente "prospeccao". Pesquisa "em andamento" de um processo encerrado aparece interrompida. */
export async function readProspectAgentRuns(limit = 40, liveIds: Set<string> = new Set()): Promise<AgentRun[]> {
  return (await readProspectRuns(limit)).map((run) => {
    const active = run.status === "running" || run.status === "queued";
    const live = active && liveIds.has(run.id);
    const status: AgentStatus = active ? (live ? "running" : "cancelled") : run.status === "completed" ? "completed" : run.status === "cancelled" ? "cancelled" : "failed";
    return {
      agentId: "prospeccao" as const, runId: run.id, status,
      task: active && !live ? "Interrompida (o aplicativo foi fechado durante a pesquisa)" : run.error ?? run.message,
      business: `${run.city}/${run.uf} · ${segmentLabel(run.segment)} · ${run.radiusKm} km`, runtime: "openstreetmap", generator: "osm",
      startedAt: run.startedAt, updatedAt: run.events.at(-1)?.at ?? run.finishedAt ?? run.startedAt, finishedAt: run.finishedAt,
      error: run.error, events: run.events.slice(-20), siteId: null, leadId: null,
    };
  });
}

/**
 * Publicações no Coolify como execuções do agente "coolify-deploy" (uma por operação do histórico).
 * O agente é a representação do serviço Coolify: só aparece trabalhando quando há operação real neste processo.
 */
export async function readPublicationAgentRuns(limit = 40, liveIds: Set<string> = new Set()): Promise<AgentRun[]> {
  const runs: AgentRun[] = [];
  for (const record of await listPublications()) {
    for (const op of record.operations) {
      const active = op.status === "preparing" || op.status === "deploying";
      const live = active && liveIds.has(op.id);
      const lastEvent = op.events.at(-1);
      runs.push({
        agentId: "coolify-deploy", runId: op.id,
        status: active ? (live ? "running" : "cancelled") : op.status === "published" ? "completed" : "failed",
        task: active && !live ? "Interrompida (o aplicativo foi fechado durante a publicação; use Verificar na ficha)" : op.status === "failed" ? op.error ?? "Falha na publicação" : lastEvent?.message ?? "Publicação",
        business: `${record.business.name} (${record.business.city}/${record.business.uf})`, runtime: "coolify", generator: "coolify",
        startedAt: op.startedAt, updatedAt: lastEvent?.at ?? op.finishedAt ?? op.startedAt, finishedAt: op.finishedAt, error: op.error,
        events: op.events.slice(-20).map((event) => ({ at: event.at, phase: event.message })), siteId: op.siteId, leadId: record.leadId,
        stage: op.status === "deploying" ? "deploying" : "working",
        url: op.status === "published" && record.publishedSiteId === op.siteId ? record.url : null,
      });
    }
  }
  return runs.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")).slice(0, limit);
}

/** Todas as execuções reais (gerador + prospecção + publicações), da mais recente à mais antiga. */
export async function readAllRuns(limit = 40): Promise<AgentRun[]> {
  const [demos, prospects, publications] = await Promise.all([
    readJobs(limit, liveJobIds(), true), readProspectAgentRuns(limit, liveProspectJobIds()), readPublicationAgentRuns(limit, liveOperationIds()),
  ]);
  return [...demos, ...prospects, ...publications].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")).slice(0, limit * 4);
}

const AGENTS: { id: AgentId; name: string; role: string; runtime: string }[] = [
  { id: "gerador-de-demos", name: "Agente Gerador de Demos", role: "Cria sites demonstrativos V6 para os leads selecionados, com fila e controles próprios", runtime: "claude-code" },
  { id: "prospeccao", name: "Agente de Prospecção", role: "Busca, analisa e qualifica leads e monta rascunhos de abordagem (primeiro contato sem link, respostas por situação); não cria demos nem envia mensagens. Usa OpenStreetMap, HTTP e regras explicáveis, sem IA generativa", runtime: "openstreetmap" },
  { id: "coolify-deploy", name: "Coolify Deploy Agent", role: "Deployment & Hosting: publica e gerencia as demos no Coolify (GitHub como complemento). Representa o serviço real; só age quando o administrador publica", runtime: "coolify" },
  { id: "revisor-de-demos", name: "Revisor de Demos", role: "Acompanha o QA real, as capturas e as pendências. A aprovação final continua sendo sua", runtime: "sellora-qa" },
];

/** Por quanto tempo uma conclusão aparece como "success" antes de o agente voltar a ficar disponível. */
export const SUCCESS_VISIBLE_MS = 3 * 60_000;

export function visualState(current: AgentRun | null, last: AgentRun | null, now = Date.now()): AgentVisualState {
  if (current) return current.stage === "deploying" ? "deploying" : "working";
  if (!last) return "idle";
  if (last.status === "failed") return "error";
  const finished = Date.parse(last.finishedAt ?? last.updatedAt ?? "");
  if ((last.status === "completed" || last.status === "waiting_approval") && Number.isFinite(finished) && now - finished < SUCCESS_VISIBLE_MS) return "success";
  return "idle";
}

export async function agentRegistry(): Promise<AgentRecord[]> {
  const runs = await readAllRuns(40);
  return AGENTS.map((agent) => {
    const own = runs.filter((run) => run.agentId === agent.id);
    const current = own.find((run) => run.status === "running") ?? null;
    const last = own.find((run) => run.status !== "running") ?? null;
    return {
      id: agent.id, name: agent.name, type: "worker" as const, role: agent.role,
      runtime: current?.runtime ?? last?.runtime ?? agent.runtime, visual: visualState(current, last),
      status: current ? "running" as const : agent.id === "revisor-de-demos" && last ? last.status : "idle" as const, currentRun: current, lastRun: last, recent: own.slice(0, 10),
    };
  });
}

/** Formato consumido pelo runtime `custom` do Claw3D (`GET /state`): agentes em `active`, identidade e runtime. */
export async function claw3dState() {
  const agents = await agentRegistry();
  return {
    runtime: { name: "Sellora Agent Bridge", version: APP_PACKAGE_VERSION, vendor: "Sellora", status: "ok", active_model: CLAUDE_DEMO_MODEL },
    profile: "sellora",
    active: Object.fromEntries(agents.map((agent) => [agent.id, agent.runtime === "codex-app-server" ? "codex" : agent.runtime === "openstreetmap" || agent.runtime === "coolify" ? agent.runtime : CLAUDE_DEMO_MODEL])),
    identity: null,
    sellora: { agents },
  };
}

export function claw3dRegistry() {
  return { models: { [CLAUDE_DEMO_MODEL]: { provider: "claude-code", use: "textos e código das demos" }, codex: { provider: "codex-app-server", use: "imagens das demos" }, coolify: { provider: "coolify", use: "publicação das demos (infraestrutura, não é modelo de IA)" } } };
}

/** Diferença entre dois retratos: vira eventos de ciclo de vida no formato `agent` do Claw3D (start, etapa, fim, erro). */
export function lifecycleEvents(previous: Map<string, AgentRun>, runs: AgentRun[]) {
  const events: { agentId: AgentId; runId: string; phase: "start" | "progress" | "end" | "error"; text: string; at: string; business: string; siteId: string | null; leadId: string | null; generator: string; stage?: "working" | "deploying"; reviewStatus?: AgentStatus }[] = [];
  for (const run of runs) {
    const before = previous.get(run.runId);
    const base = { agentId: run.agentId, runId: run.runId, at: run.updatedAt ?? new Date().toISOString(), business: run.business, siteId: run.siteId, leadId: run.leadId, generator: run.generator, ...(run.stage ? { stage: run.stage } : {}), ...(run.agentId === "revisor-de-demos" ? { reviewStatus: run.status } : {}) };
    if (run.status === "running" && before?.status !== "running") events.push({ ...base, phase: "start", text: run.task });
    else if (run.status === "running" && before && before.task !== run.task) events.push({ ...base, phase: "progress", text: run.task });
    else if (before?.status === "running" && run.status !== "running") events.push({ ...base, phase: run.status === "failed" || run.status === "cancelled" ? "error" : "end", text: run.error ?? run.task });
    else if (run.agentId === "revisor-de-demos" && before && (before.status !== run.status || before.task !== run.task)) events.push({ ...base, phase: run.status === "failed" || run.status === "cancelled" ? "error" : "end", text: run.error ?? run.task });
  }
  return events;
}

/** Endereço local do escritório 3D (Claw3D + Sellora Gateway Adapter, ver integrations/claw3d). */
export const claw3dBaseUrl = () => (process.env.SELLORA_CLAW3D_URL || "http://127.0.0.1:3190").replace(/\/$/, "");
const adapterHealthUrl = () => (process.env.SELLORA_CLAW3D_ADAPTER_HEALTH || "http://127.0.0.1:18790/health");

export interface Claw3dSceneStatus {
  available: boolean; url: string | null; bridge: "connected" | "disconnected" | "unknown"; message: string;
}

/** Confere se o escritório 3D local está no ar. Só localhost; nada de credenciais na resposta. */
export async function claw3dScene(fetcher: typeof fetch = fetch): Promise<Claw3dSceneStatus> {
  const base = claw3dBaseUrl();
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(base)) {
    return { available: false, url: null, bridge: "unknown", message: "SELLORA_CLAW3D_URL precisa apontar para 127.0.0.1 ou localhost." };
  }
  const probe = async (url: string) => {
    try { const response = await fetcher(url, { cache: "no-store", signal: AbortSignal.timeout(1500) }); return response.ok ? await response.json().catch(() => ({})) : null; } catch { return null; }
  };
  const [studio, adapter] = await Promise.all([probe(`${base}/api/health`), probe(adapterHealthUrl())]);
  if (!studio) {
    return { available: false, url: null, bridge: "unknown", message: "Escritório 3D desligado. No aplicativo Windows ele inicia junto com a Sellora quando o Claw3D está preparado; no desenvolvimento rode `node integrations/claw3d/setup.mjs` uma vez e depois `node integrations/claw3d/launcher.mjs`." };
  }
  const bridge = adapter?.bridge === "connected" ? "connected" : adapter ? "disconnected" : "unknown";
  return {
    available: true, url: `${base}/__sellora/office`, bridge,
    message: bridge === "connected" ? "Escritório 3D conectado aos eventos reais da Sellora." : "Escritório 3D no ar, mas o adaptador ainda não recebe eventos da Sellora (reconectando).",
  };
}
