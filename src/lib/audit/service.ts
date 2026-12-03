import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { demoDataRoot } from "../demos/codex-server";
import { checkSite, safeFetch, UnsafeUrlError } from "../prospecting/site-check";
import { runBrowserAudit, type BrowserAuditResult } from "./browser";
import { buildChecks, limitationsFor, scoreChecks } from "./scoring";
import { auditReportSchema, summarizeAudit, type AuditReport, type AuditSummary } from "./types";

/**
 * Auditoria de site (Fase 1A). Relatórios em <dados>/audits/<id>/report.json, com as capturas em WebP
 * ao lado (entram nos backups). Uma auditoria por vez: cada uma abre um navegador e simula 4G.
 */

export const auditsRoot = () => path.join(demoDataRoot(), "audits");
const auditId = z.uuid();
export const SHOT_LABELS: Record<string, string> = { desktop: "Computador (primeira tela)", "desktop-full": "Computador (página inteira)", mobile: "Celular (primeira tela)" };

export class AuditError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function normalizeAuditUrl(raw: string): string {
  const value = raw.trim();
  if (!value || value.length > 2000) throw new AuditError("Informe o endereço do site.");
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value) && !/^https?:\/\//i.test(value)) throw new AuditError("Só endereços http:// ou https://.");
  const withScheme = /^https?:\/\//i.test(value) ? value : `http://${value}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new AuditError("Endereço de site inválido.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new AuditError("Só endereços http:// ou https://.");
  url.hash = "";
  return url.toString();
}

let running: Promise<unknown> = Promise.resolve();
let busy = false;
export const auditRunning = () => busy;

/**
 * Fila única das medições em navegador (auditoria e comparação antes/depois): uma por vez, porque cada uma
 * abre um navegador e simula 4G com CPU mais lenta; duas juntas distorceriam os tempos uma da outra.
 */
export function enqueueBrowserJob<T>(task: () => Promise<T>): Promise<T> {
  const job = async () => {
    busy = true;
    try {
      return await task();
    } finally {
      busy = false;
    }
  };
  const next = running.then(job, job);
  running = next.catch(() => undefined);
  return next;
}

async function probe(url: string, signal: AbortSignal): Promise<boolean | null> {
  try {
    const r = await safeFetch(url, signal);
    return r.status < 400;
  } catch (error) {
    return error instanceof UnsafeUrlError ? false : null;
  }
}

async function httpFacts(url: string): Promise<AuditReport["http"] & { finalUrl: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 40_000);
  try {
    const site = await checkSite(url, controller.signal);
    let redirectsToHttps: boolean | null = null;
    let robotsTxt: boolean | null = null;
    let sitemap: boolean | null = null;
    if (site.reachable && site.finalUrl) {
      const origin = new URL(site.finalUrl).origin;
      if (site.https) {
        try {
          const plain = await safeFetch(origin.replace(/^https:/, "http:") + "/", controller.signal);
          redirectsToHttps = plain.finalUrl.startsWith("https://");
        } catch {
          redirectsToHttps = null;
        }
      }
      try {
        const robots = await safeFetch(`${origin}/robots.txt`, controller.signal);
        robotsTxt = robots.status < 400;
        const declared = robotsTxt && /^\s*sitemap\s*:/im.test(robots.html);
        sitemap = declared || (await probe(`${origin}/sitemap.xml`, controller.signal)) === true;
      } catch {
        robotsTxt = null;
      }
    }
    return {
      reachable: site.reachable,
      status: site.httpStatus,
      https: site.https,
      redirectsToHttps,
      error: site.error,
      blocked: site.blocked,
      robotsTxt,
      sitemap,
      freeHost: site.freeHost,
      finalUrl: site.finalUrl,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function toWebp(png: Buffer): Promise<{ data: Buffer; ext: "webp" | "png"; width: number; height: number }> {
  try {
    const { default: sharp } = await import("sharp");
    const image = sharp(png);
    const meta = await image.metadata();
    const data = await image.webp({ quality: 78 }).toBuffer();
    return { data, ext: "webp", width: meta.width ?? 0, height: meta.height ?? 0 };
  } catch {
    // Sem sharp, guarda o PNG (mais pesado, mesmo conteúdo). Dimensões lidas do cabeçalho IHDR.
    return { data: png, ext: "png", width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  }
}

/** Roda a auditoria completa e grava o relatório. `browser` é injetável nos testes. */
export function runAudit(input: { url: string; leadId?: string | null }, deps: { browser?: (url: string) => Promise<BrowserAuditResult>; now?: () => Date } = {}): Promise<AuditReport> {
  const url = normalizeAuditUrl(input.url);
  const leadId = input.leadId ? z.string().max(100).parse(input.leadId) : null;
  return enqueueBrowserJob(async () => {
    const now = deps.now ?? (() => new Date());
    const started = now();
    const http = await httpFacts(url);
    const target = http.finalUrl ?? url;
    const browser: BrowserAuditResult = http.reachable
      ? await (deps.browser ?? runBrowserAudit)(target)
      : { executed: false, name: null, reason: "o site não respondeu na verificação HTTP", desktop: null, mobile: null, shots: {} };
    const { finalUrl, ...httpReport } = http;
    const checks = buildChecks(httpReport, browser.desktop, browser.mobile, started);
    const { scores, overall } = scoreChecks(checks);
    const id = randomUUID();
    const dir = path.join(auditsRoot(), id);
    const staging = `${dir}.tmp`;
    await mkdir(staging, { recursive: true });
    const shots = await writeShots(staging, browser.shots);
    const report: AuditReport = auditReportSchema.parse({
      id,
      leadId,
      url,
      finalUrl: finalUrl ?? browser.mobile?.finalUrl ?? browser.desktop?.finalUrl ?? null,
      createdAt: started.toISOString(),
      durationMs: Math.max(0, now().getTime() - started.getTime()),
      browser: { executed: browser.executed, name: browser.name, reason: browser.reason },
      http: httpReport,
      desktop: browser.desktop,
      mobile: browser.mobile,
      checks,
      scores,
      overall,
      shots,
      limitations: limitationsFor(httpReport, browser, browser.mobile),
    });
    await writeFile(path.join(staging, "report.json"), JSON.stringify(report, null, 2));
    await rename(staging, dir);
    return report;
  });
}

/** Converte as capturas para WebP e grava na pasta do relatório. */
export async function writeShots(dir: string, raw: Record<string, Buffer>): Promise<AuditReport["shots"]> {
  const shots: AuditReport["shots"] = [];
  for (const [name, png] of Object.entries(raw)) {
    const image = await toWebp(png);
    // `dir` fica sempre dentro da pasta de dados (audits/ ou comparisons/): não rastrear o projeto inteiro.
    await writeFile(path.join(/*turbopackIgnore: true*/ dir, `${name}.${image.ext}`), image.data);
    shots.push({ name: `${name}.${image.ext}`, label: SHOT_LABELS[name] ?? name, width: image.width, height: image.height });
  }
  return shots;
}

export async function readAudit(id: string): Promise<AuditReport> {
  const dir = path.join(auditsRoot(), auditId.parse(id));
  let raw: string;
  try {
    raw = await readFile(path.join(dir, "report.json"), "utf8");
  } catch {
    throw new AuditError("Auditoria não encontrada.", 404);
  }
  const parsed = auditReportSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new AuditError("Relatório de auditoria ilegível.", 422);
  return parsed.data;
}

export async function listAudits(filter: { leadId?: string | null; url?: string | null } = {}): Promise<AuditSummary[]> {
  const entries = await readdir(auditsRoot(), { withFileTypes: true }).catch(() => []);
  const out: AuditSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !auditId.safeParse(entry.name).success) continue;
    try {
      const report = await readAudit(entry.name);
      if (filter.leadId && report.leadId !== filter.leadId) continue;
      if (filter.url && report.url !== filter.url) continue;
      out.push(summarizeAudit(report));
    } catch {
      /* relatório incompleto ou de outra versão */
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Arquivo de captura de uma auditoria (nome validado contra o relatório). */
export async function readAuditShot(id: string, name: string): Promise<{ data: Buffer; type: string }> {
  const report = await readAudit(id);
  const shot = report.shots.find((s) => s.name === name);
  if (!shot) throw new AuditError("Captura não encontrada.", 404);
  const data = await readFile(path.join(auditsRoot(), id, shot.name));
  return { data, type: shot.name.endsWith(".webp") ? "image/webp" : "image/png" };
}
