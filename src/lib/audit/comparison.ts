import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { demoDataRoot } from "../demos/codex-server";
import { runBrowserAudit, type BrowserAuditOptions, type BrowserAuditResult } from "./browser";
import { compareChecks, comparisonLimitations } from "./compare";
import { serveDemoSite } from "./demo-server";
import { buildChecks } from "./scoring";
import { AuditError, enqueueBrowserJob, listAudits, normalizeAuditUrl, readAudit, runAudit, writeShots } from "./service";
import { comparisonReportSchema, summarizeComparison, type AuditReport, type ComparisonReport, type ComparisonSummary } from "./types";

/**
 * Comparação antes/depois (Fase 1B): o site atual do lead × a demo V6, medidos pelo mesmo motor (`runBrowserAudit`)
 * com as mesmas passagens. Relatórios em <dados>/comparisons/<id>/report.json, capturas da demo em WebP ao lado
 * (entram nos backups junto com o resto da pasta de dados). As capturas do "antes" ficam na auditoria referenciada.
 */

export const comparisonsRoot = () => path.join(demoDataRoot(), "comparisons");
const comparisonId = z.uuid();
const siteIdSchema = z.uuid();
/** Auditoria do site atual reaproveitada se for desta idade ou mais nova (e o navegador tiver rodado). */
export const BEFORE_MAX_AGE_DAYS = 7;

/** Na demo não há hospedagem para verificar: itens de HTTPS, domínio, sitemap e disponibilidade não são gerados. */
const NO_HOSTING: AuditReport["http"] = { reachable: false, status: null, https: false, redirectsToHttps: null, error: null, blocked: false, robotsTxt: null, sitemap: null, freeHost: null };

const stamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export interface ComparisonDeps {
  browser?: (url: string, opts: BrowserAuditOptions) => Promise<BrowserAuditResult>;
  audit?: typeof runAudit;
  now?: () => Date;
}

async function beforeAudit(url: string, leadId: string | null, fresh: boolean, deps: ComparisonDeps, now: Date): Promise<{ report: AuditReport; reused: boolean }> {
  if (!fresh) {
    const limit = now.getTime() - BEFORE_MAX_AGE_DAYS * 86_400_000;
    const recent = (await listAudits({ leadId, url })).find((a) => a.browser && new Date(a.createdAt).getTime() >= limit);
    if (recent) {
      const report = await readAudit(recent.id).catch(() => null);
      if (report) return { report, reused: true };
    }
  }
  return { report: await (deps.audit ?? runAudit)({ url, leadId }), reused: false };
}

/**
 * Compara o site atual com a demo. `url` é o site do lead (sem site: a demo é medida sozinha).
 * O "antes" reaproveita a auditoria mais recente do mesmo endereço feita há até 7 dias, salvo `freshBefore`.
 */
export async function runComparison(
  input: { siteId: string; leadId?: string | null; url?: string | null; freshBefore?: boolean },
  deps: ComparisonDeps = {},
): Promise<ComparisonReport> {
  const parsedSite = siteIdSchema.safeParse(input.siteId);
  if (!parsedSite.success) throw new AuditError("Demo inválida.");
  const siteId = parsedSite.data;
  const leadId = input.leadId ? z.string().max(100).parse(input.leadId) : null;
  const url = input.url?.trim() ? normalizeAuditUrl(input.url) : null;
  const now = deps.now ?? (() => new Date());
  const started = now();

  // Confere a demo antes de gastar a medição do site atual.
  const probe = await serveDemoSite(siteId);
  if (!probe) throw new AuditError("Demo V6 não encontrada neste computador (os arquivos ficam na pasta de dados de quem gerou).", 404);
  await probe.close();

  const before = url ? await beforeAudit(url, leadId, !!input.freshBefore, deps, started) : null;

  const demoStarted = now();
  const browser = await enqueueBrowserJob(async () => {
    const server = await serveDemoSite(siteId);
    if (!server) return { executed: false, name: null, reason: "a demo deixou de existir durante a medição", desktop: null, mobile: null, shots: {} } satisfies BrowserAuditResult;
    try {
      return await (deps.browser ?? runBrowserAudit)(server.entry, { allow: (target) => target.origin === server.origin });
    } finally {
      await server.close();
    }
  });

  const checks = buildChecks(NO_HOSTING, browser.desktop, browser.mobile, demoStarted);
  const result = compareChecks(
    before ? { checks: before.report.checks, measured: !!(before.report.desktop || before.report.mobile), mobile: before.report.mobile } : null,
    { checks, measured: !!(browser.desktop || browser.mobile), mobile: browser.mobile },
  );

  const id = randomUUID();
  const dir = path.join(comparisonsRoot(), id);
  const staging = `${dir}.tmp`;
  await mkdir(staging, { recursive: true });
  const shots = await writeShots(staging, browser.shots);
  const demo: ComparisonReport["demo"] = {
    siteId,
    title: browser.desktop?.dom.title ?? browser.mobile?.dom.title ?? null,
    browser: { executed: browser.executed, name: browser.name, reason: browser.reason },
    desktop: browser.desktop,
    mobile: browser.mobile,
    checks,
    shots,
  };
  const b = before?.report ?? null;
  const report: ComparisonReport = comparisonReportSchema.parse({
    id,
    leadId,
    createdAt: started.toISOString(),
    durationMs: Math.max(0, now().getTime() - started.getTime()),
    before: b && before ? {
      auditId: b.id, url: b.url, finalUrl: b.finalUrl, createdAt: b.createdAt, reused: before.reused,
      browser: { executed: b.browser.executed, reason: b.browser.reason }, overall: b.overall, shots: b.shots,
    } : null,
    demo,
    ...result,
    limitations: comparisonLimitations(b, demo, { before: b ? stamp.format(new Date(b.createdAt)) : null, demo: stamp.format(demoStarted) }),
  });
  await writeFile(path.join(staging, "report.json"), JSON.stringify(report, null, 2));
  await rename(staging, dir);
  return report;
}

export async function readComparison(id: string): Promise<ComparisonReport> {
  const dir = path.join(comparisonsRoot(), comparisonId.parse(id));
  let raw: string;
  try {
    raw = await readFile(path.join(dir, "report.json"), "utf8");
  } catch {
    throw new AuditError("Comparação não encontrada.", 404);
  }
  const parsed = comparisonReportSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new AuditError("Relatório de comparação ilegível.", 422);
  return parsed.data;
}

export async function listComparisons(filter: { leadId?: string | null; siteId?: string | null } = {}): Promise<ComparisonSummary[]> {
  const entries = await readdir(comparisonsRoot(), { withFileTypes: true }).catch(() => []);
  const out: ComparisonSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !comparisonId.safeParse(entry.name).success) continue;
    try {
      const report = await readComparison(entry.name);
      if (filter.leadId && report.leadId !== filter.leadId) continue;
      if (filter.siteId && report.demo.siteId !== filter.siteId) continue;
      out.push(summarizeComparison(report));
    } catch {
      /* relatório incompleto ou de outra versão */
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Captura da demo numa comparação (nome validado contra o relatório). */
export async function readComparisonShot(id: string, name: string): Promise<{ data: Buffer; type: string }> {
  const report = await readComparison(id);
  const shot = report.demo.shots.find((s) => s.name === name);
  if (!shot) throw new AuditError("Captura não encontrada.", 404);
  const data = await readFile(path.join(comparisonsRoot(), id, shot.name));
  return { data, type: shot.name.endsWith(".webp") ? "image/webp" : "image/png" };
}
