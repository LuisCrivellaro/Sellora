import { execFile } from "node:child_process";
import { lookup } from "node:dns/promises";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { backupStatus, freeDiskBytes } from "../backup/service";
import { findBrowser, findCodex } from "../demos/cli-locations.mjs";
import { claudeTextStatus } from "../demos/claude-server";
import { demoDataRoot } from "../demos/codex-server";
import { readRecentLogs } from "../logging/logger";
import { liveProspectJobIds } from "../prospecting/jobs";
import { isSupabaseConfigured } from "../supabase/config";
import { APP_VERSION } from "../version";

/**
 * Painel de saúde (Fase 3C): verificações rápidas do que o app precisa para
 * funcionar neste computador. Só leitura, exceto um arquivo temporário de
 * teste de escrita (apagado na hora) nas pastas de dados e de backups. Nunca
 * mostra segredos: só se algo está configurado.
 */

export type HealthLevel = "ok" | "aviso" | "erro" | "info";
export type HealthGroup = "aplicativo" | "armazenamento" | "ferramentas" | "rede" | "tarefas";

export interface HealthCheck {
  id: string;
  group: HealthGroup;
  label: string;
  level: HealthLevel;
  detail: string;
  /** O que fazer quando não está ok. */
  action?: string;
}

export interface HealthReport {
  at: string;
  checks: HealthCheck[];
  summary: Record<HealthLevel, number>;
}

export interface HealthDeps {
  now: () => Date;
  dataDir: () => string;
  backupDir: () => Promise<{ root: string; lastAuto: string | null; enabled: boolean; intervalHours: number }>;
  freeBytes: (dir: string) => Promise<number | null>;
  writable: (dir: string) => Promise<string | null>;
  claude: () => Promise<{ available: boolean; message: string }>;
  codex: () => Promise<{ path: string; version: string | null } | null>;
  browser: () => Promise<string | null>;
  dns: (host: string) => Promise<boolean>;
  demoJobs: (dir: string) => Promise<Record<string, number>>;
  prospectJobs: () => number;
  recentErrors: (since: Date) => Promise<{ count: number; last: string | null }>;
  supabase: () => boolean;
  cloudAi: () => boolean;
}

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const fmtBytes = (n: number) => (n >= GB ? `${(n / GB).toFixed(1).replace(".", ",")} GB` : `${Math.round(n / MB)} MB`);

function withTimeout<T>(task: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([task, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

/** Grava e apaga um arquivo de teste; devolve o código do erro (ex.: ENOSPC, EACCES) ou null. */
export async function probeWritable(dir: string): Promise<string | null> {
  const file = path.join(dir, `.sellora-health-${process.pid}-${Date.now()}`);
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(file, "ok");
    await rm(file, { force: true });
    return null;
  } catch (error) {
    await rm(file, { force: true }).catch(() => undefined);
    return (error as NodeJS.ErrnoException).code ?? "ERRO";
  }
}

/** Contagem dos jobs de demo gravados por status ("running" no disco sem processo = interrompido). */
export async function countDemoJobs(dataDir: string): Promise<Record<string, number>> {
  const dir = path.join(dataDir, "jobs");
  const out: Record<string, number> = {};
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!name.endsWith(".json") || !z.uuid().safeParse(name.slice(0, -5)).success) continue;
    try {
      const status = String(JSON.parse(await readFile(path.join(dir, name), "utf8")).status ?? "desconhecido");
      out[status] = (out[status] ?? 0) + 1;
    } catch {
      out.ilegivel = (out.ilegivel ?? 0) + 1;
    }
  }
  return out;
}

function versionOf(file: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(file, ["--version"], { timeout: 8000, windowsHide: true, shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(file) }, (error, stdout) => {
      resolve(error ? null : String(stdout).trim().split(/\s+/).find((w) => /\d+\.\d+/.test(w)) ?? null);
    });
  });
}

export const defaultHealthDeps: HealthDeps = {
  now: () => new Date(),
  dataDir: demoDataRoot,
  backupDir: async () => {
    const s = await backupStatus();
    return { root: s.root, lastAuto: s.lastAuto?.createdAt ?? null, enabled: s.settings.enabled, intervalHours: s.settings.intervalHours };
  },
  freeBytes: (dir) => freeDiskBytes(dir),
  writable: probeWritable,
  claude: () => claudeTextStatus(),
  codex: async () => {
    const found = await findCodex();
    return found ? { path: found.path, version: await versionOf(found.path) } : null;
  },
  browser: async () => (await findBrowser())?.path ?? null,
  dns: async (host) => withTimeout(lookup(host).then(() => true, () => false), 4000, false),
  demoJobs: countDemoJobs,
  prospectJobs: () => liveProspectJobIds().size,
  recentErrors: async (since) => {
    const { entries } = await readRecentLogs({ minLevel: "error", days: 2, limit: 200 });
    const recent = entries.filter((e) => Date.parse(e.at) >= since.getTime());
    return { count: recent.length, last: recent[0] ? `${recent[0].source}: ${recent[0].error?.message ?? recent[0].message ?? recent[0].event}` : null };
  },
  supabase: () => isSupabaseConfigured(),
  cloudAi: () => !!process.env.SELLORA_ANTHROPIC_API_KEY,
};

const ago = (from: Date, to: Date) => {
  const h = Math.round((to.getTime() - from.getTime()) / 3_600_000);
  return h < 1 ? "há menos de 1 hora" : h < 48 ? `há ${h} h` : `há ${Math.round(h / 24)} dias`;
};

const writeError = (code: string) =>
  code === "ENOSPC" ? "disco cheio" : code === "EACCES" || code === "EPERM" ? "sem permissão de escrita" : code === "EROFS" ? "pasta só de leitura" : `erro ${code}`;

export async function runHealthChecks(deps: HealthDeps = defaultHealthDeps): Promise<HealthReport> {
  const now = deps.now();
  const dataDir = deps.dataDir();
  const safe = <T>(task: () => Promise<T>, fallback: T) => task().catch(() => fallback);

  const [backup, dataWrite, freeData, claude, codex, browser, online, demoJobs, errors] = await Promise.all([
    safe(deps.backupDir, null),
    safe(() => deps.writable(dataDir), "ERRO"),
    safe(() => deps.freeBytes(dataDir), null),
    withTimeout(safe(deps.claude, { available: false, message: "Não foi possível consultar o Claude Code." }), 25_000, { available: false, message: "O Claude Code não respondeu em 25 s." }),
    withTimeout(safe(deps.codex, null), 12_000, null),
    safe(deps.browser, null),
    safe(() => deps.dns("overpass-api.de"), false),
    safe(() => deps.demoJobs(dataDir), {} as Record<string, number>),
    safe(() => deps.recentErrors(new Date(now.getTime() - 86_400_000)), { count: 0, last: null }),
  ]);
  const backupWrite = backup ? await safe(() => deps.writable(backup.root), "ERRO") : "ERRO";
  const checks: HealthCheck[] = [];

  const uptime = Math.round(process.uptime() / 60);
  checks.push({ id: "servidor", group: "aplicativo", label: "Servidor local", level: "ok", detail: `Sellora ${APP_VERSION} · Node ${process.version} · ${process.platform} · ativo há ${uptime < 60 ? `${uptime} min` : `${Math.round(uptime / 60)} h`}` });
  checks.push({
    id: "modo", group: "aplicativo", label: "Onde ficam os dados do CRM", level: "info",
    detail: deps.supabase() ? "Supabase configurado: o CRM fica no banco, com login." : "Modo local: o CRM fica no navegador deste aplicativo; os backups guardam uma cópia.",
  });
  checks.push({ id: "ia-nuvem", group: "aplicativo", label: "IA na nuvem (opcional)", level: "info", detail: deps.cloudAi() ? "Chave da API configurada no servidor (o valor nunca é mostrado)." : "Desligada: as demos usam o Claude Code local." });

  checks.push(dataWrite === null
    ? { id: "dados", group: "armazenamento", label: "Pasta de dados", level: "ok", detail: `Gravação ok em ${dataDir}` }
    : { id: "dados", group: "armazenamento", label: "Pasta de dados", level: "erro", detail: `Não foi possível gravar em ${dataDir} (${writeError(dataWrite)}).`, action: "Libere espaço ou corrija a permissão da pasta; demos, auditorias e jobs dependem dela." });

  if (!backup) checks.push({ id: "backups", group: "armazenamento", label: "Backups", level: "erro", detail: "Não foi possível ler a pasta de backups.", action: "Confira a pasta em Configurações › Backups." });
  else if (backupWrite !== null) checks.push({ id: "backups", group: "armazenamento", label: "Backups", level: "erro", detail: `Não foi possível gravar em ${backup.root} (${writeError(backupWrite)}).`, action: "Sem isso, nenhum backup novo é criado. Libere espaço ou corrija a permissão." });
  else if (!backup.enabled) checks.push({ id: "backups", group: "armazenamento", label: "Backups", level: "aviso", detail: "Backup automático desligado.", action: "Ligue em Configurações › Backups." });
  else if (!backup.lastAuto) checks.push({ id: "backups", group: "armazenamento", label: "Backups", level: "aviso", detail: "Nenhum backup automático ainda.", action: "Ele roda ao abrir o app; ou use \"Fazer backup agora\"." });
  else {
    const late = now.getTime() - Date.parse(backup.lastAuto) > backup.intervalHours * 2 * 3_600_000;
    checks.push({ id: "backups", group: "armazenamento", label: "Backups", level: late ? "aviso" : "ok", detail: `Último automático ${ago(new Date(backup.lastAuto), now)}.`, ...(late ? { action: "Atrasado: o app ficou fechado ou o backup falhou. Confira os registros abaixo." } : {}) });
  }

  if (freeData === null) checks.push({ id: "disco", group: "armazenamento", label: "Espaço em disco", level: "info", detail: "O sistema não informou o espaço livre." });
  else {
    const level: HealthLevel = freeData < 200 * MB ? "erro" : freeData < GB ? "aviso" : "ok";
    checks.push({ id: "disco", group: "armazenamento", label: "Espaço em disco", level, detail: `${fmtBytes(freeData)} livres no disco da pasta de dados.`, ...(level !== "ok" ? { action: "Pouco espaço: backups, imagens das demos e capturas podem falhar. Libere espaço." } : {}) });
  }

  checks.push(claude.available
    ? { id: "claude", group: "ferramentas", label: "Claude Code", level: "ok", detail: claude.message || "Disponível para textos e revisão das demos." }
    : { id: "claude", group: "ferramentas", label: "Claude Code", level: "aviso", detail: claude.message || "Indisponível.", action: "Sem ele, as demos V6 não são geradas. Instale ou faça login no Claude Code." });
  checks.push(codex
    ? { id: "codex", group: "ferramentas", label: "Codex", level: "ok", detail: `${codex.version ? `Versão ${codex.version}` : "Encontrado"} em ${codex.path}.` }
    : { id: "codex", group: "ferramentas", label: "Codex", level: "aviso", detail: "Não encontrado.", action: "Sem ele, as demos usam composições gráficas no lugar das imagens geradas." });
  checks.push(browser
    ? { id: "navegador", group: "ferramentas", label: "Navegador para auditoria e QA", level: "ok", detail: browser }
    : { id: "navegador", group: "ferramentas", label: "Navegador para auditoria e QA", level: "erro", detail: "Nenhum Edge, Chrome ou Chromium encontrado.", action: "Instale o Microsoft Edge ou o Google Chrome: auditoria, comparação e QA visual dependem dele." });

  checks.push(online
    ? { id: "internet", group: "rede", label: "Internet", level: "ok", detail: "Nomes resolvidos (teste com o servidor do OpenStreetMap usado na prospecção)." }
    : { id: "internet", group: "rede", label: "Internet", level: "aviso", detail: "Sem resposta de DNS em 4 s.", action: "Sem internet, prospecção, auditoria e publicação não funcionam; o CRM e os backups continuam." });

  const interrupted = demoJobs.running ?? 0;
  const paused = demoJobs.paused ?? 0;
  const total = Object.values(demoJobs).reduce((s, n) => s + n, 0);
  const prospect = deps.prospectJobs();
  checks.push({
    id: "jobs", group: "tarefas", label: "Gerações de demos", level: interrupted || demoJobs.ilegivel ? "aviso" : "ok",
    detail: total === 0 ? "Nenhuma geração registrada." : `${total} registradas: ${demoJobs.completed ?? 0} concluídas, ${paused} pausadas, ${interrupted} interrompidas, ${demoJobs.failed ?? 0} com falha${demoJobs.ilegivel ? `, ${demoJobs.ilegivel} ilegíveis` : ""}.`,
    ...(interrupted ? { action: "Interrompidas pelo fechamento do app voltam como pausadas na fila de demos: retome ou cancele lá." } : {}),
  });
  checks.push({ id: "prospeccao", group: "tarefas", label: "Pesquisas de prospecção", level: "info", detail: prospect ? `${prospect} em andamento neste servidor.` : "Nenhuma em andamento." });
  checks.push(errors.count === 0
    ? { id: "registros", group: "tarefas", label: "Erros nas últimas 24 h", level: "ok", detail: "Nenhum erro registrado." }
    : { id: "registros", group: "tarefas", label: "Erros nas últimas 24 h", level: "aviso", detail: `${errors.count} erro(s). Último: ${errors.last}`, action: "Veja os registros recentes abaixo." });

  const summary: Record<HealthLevel, number> = { ok: 0, aviso: 0, erro: 0, info: 0 };
  for (const c of checks) summary[c.level]++;
  return { at: now.toISOString(), checks, summary };
}
