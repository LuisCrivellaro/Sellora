import type { ChildProcess } from "node:child_process";
import { lookup } from "node:dns/promises";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { findBrowser } from "../demos/cli-locations.mjs";
import { Cdp, killBrowser, launch } from "../demos/v6/qa-browser";
import { isPrivateAddress } from "../prospecting/site-check";
import type { AuditPass } from "./types";

/**
 * Passagens no navegador real (Chrome/Edge headless via DevTools Protocol):
 * 1. computador 1440×900, rede e CPU sem limites — capturas;
 * 2. celular 390×844, 4G (150 ms, 1,6 Mbps) e CPU 4× mais lenta — velocidade e usabilidade no celular.
 * Cada passagem começa sem cache. Todo pedido da página passa por um filtro que bloqueia endereços internos
 * (rede local, localhost, inclusive o próprio Sellora): a página auditada é conteúdo não confiável.
 */

export const DESKTOP = { width: 1440, height: 900, mobile: false } as const;
export const MOBILE = { width: 390, height: 844, mobile: true } as const;
const MOBILE_NETWORK = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

export interface BrowserAuditResult {
  executed: boolean;
  name: string | null;
  reason: string | null;
  desktop: AuditPass | null;
  mobile: AuditPass | null;
  shots: Record<string, Buffer>;
}

/** Observadores de LCP e CLS instalados antes de qualquer script da página. */
const VITALS = `(() => {
  const v = window.__selloraVitals = { lcp: null, cls: 0 };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) v.lcp = e.renderTime || e.loadTime || e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) v.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
})();`;

/** Leitura da página depois do carregamento (síncrona; nada é clicado nem rolado). */
const DOM_SCRIPT = `(() => {
  const vw = document.documentElement.clientWidth, vh = innerHeight;
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && Number(s.opacity) > 0.05; };
  const meta = (sel) => { const m = document.querySelector(sel); return m ? (m.getAttribute('content') || '').trim() : null; };
  const nav = performance.getEntriesByType('navigation')[0];
  const paint = performance.getEntriesByName('first-contentful-paint')[0];
  const vitals = window.__selloraVitals || { lcp: null, cls: null };
  const links = [...document.querySelectorAll('a[href]')];
  const href = (a) => (a.getAttribute('href') || '').toLowerCase();
  const isWa = (h) => /wa\\.me|api\\.whatsapp\\.com|web\\.whatsapp\\.com|whatsapp\\.com\\/send|wa\\.link/.test(h);
  const isMap = (h) => /google\\.[a-z.]+\\/maps|maps\\.google|goo\\.gl\\/maps|maps\\.app\\.goo\\.gl|waze\\.com/.test(h);
  const textOf = (el) => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
  const ctaWords = /whats|ligar|liga |agend|como chegar|tra[cç]ar rota|ver rota|or[cç]ament|contat|fale|reserv|compr|pe[cç]a|pedid|marcar|consult|chamar|mensagem|cotar|cota[cç]/i;
  const cta = [];
  for (const el of document.querySelectorAll('a[href], button, [role="button"], input[type="submit"]')) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect(); if (r.top >= vh || r.bottom <= 0) continue;
    const t = textOf(el) || el.getAttribute('aria-label') || el.getAttribute('value') || '';
    if (ctaWords.test(t) || isWa(href(el)) || href(el).startsWith('tel:')) cta.push(t.slice(0, 40) || href(el).slice(0, 40));
    if (cta.length >= 5) break;
  }
  let small = 0, scanned = 0;
  for (const el of document.body ? document.body.querySelectorAll('p,span,a,li,td,label,small,div,h1,h2,h3,h4,button') : []) {
    if (++scanned > 2500) break;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 2)) continue;
    if (!shown(el)) continue;
    if (parseFloat(getComputedStyle(el).fontSize) < 12) small++;
  }
  let taps = 0;
  for (const el of document.querySelectorAll('a[href], button, [role="button"], input[type="submit"]')) {
    if (el.closest('p, li p, td') || !shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 40 && r.width < 200) taps++;
  }
  const body = document.body ? document.body.innerText || '' : '';
  const years = [...body.matchAll(/(?:©|copyright)\\s*(?:\\d{4}\\s*[-–—]\\s*)?((?:19|20)\\d{2})/gi)].map((m) => Number(m[1])).filter((y) => y >= 1995 && y <= new Date().getFullYear() + 1);
  const ld = [];
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); if (o['@type']) ld.push(...[].concat(o['@type']).map(String)); if (o['@graph']) walk(o['@graph']); }; walk(JSON.parse(s.textContent || 'null')); } catch (e) {}
  }
  const imgs = [...document.images];
  const robots = (meta('meta[name="robots"]') || '') + ' ' + (meta('meta[name="googlebot"]') || '');
  const rel = (n) => n >= 0 ? Math.round(n) : null;
  return {
    timing: {
      ttfbMs: nav ? rel(nav.responseStart) : null,
      fcpMs: paint ? rel(paint.startTime) : null,
      lcpMs: vitals.lcp != null ? rel(vitals.lcp) : null,
      domContentLoadedMs: nav && nav.domContentLoadedEventEnd ? rel(nav.domContentLoadedEventEnd) : null,
      loadMs: nav && nav.loadEventEnd ? rel(nav.loadEventEnd) : null,
      cls: vitals.cls != null ? Math.round(vitals.cls * 1000) / 1000 : null,
    },
    dom: {
      title: document.title || null,
      metaDescription: meta('meta[name="description"]'),
      lang: document.documentElement.getAttribute('lang') || null,
      viewportMeta: meta('meta[name="viewport"]'),
      canonical: !!document.querySelector('link[rel="canonical"]'),
      noindex: /noindex/i.test(robots),
      h1: [...document.querySelectorAll('h1')].map(textOf).filter(Boolean).slice(0, 5),
      ogTitle: !!document.querySelector('meta[property="og:title"]'),
      jsonLdTypes: [...new Set(ld)].slice(0, 10),
      images: imgs.length,
      // alt="" é o correto para imagem decorativa; conta só a ausência do atributo.
      imagesWithoutAlt: imgs.filter((i) => !i.hasAttribute('alt') && i.getAttribute('role') !== 'presentation' && i.getAttribute('aria-hidden') !== 'true').length,
      brokenImages: imgs.filter((i) => i.complete && i.currentSrc && !i.naturalWidth).length,
      overflowPx: Math.max(0, document.documentElement.scrollWidth - vw),
      smallText: small,
      smallTaps: taps,
      telLinks: links.filter((a) => href(a).startsWith('tel:')).length,
      whatsappLinks: links.filter((a) => isWa(href(a))).length,
      mailtoLinks: links.filter((a) => href(a).startsWith('mailto:')).length,
      mapsLinks: links.filter((a) => isMap(href(a))).length + [...document.querySelectorAll('iframe[src]')].filter((f) => isMap((f.getAttribute('src') || '').toLowerCase())).length,
      forms: document.forms.length,
      ctaAboveFold: cta,
      copyrightYear: years.length ? Math.max(...years) : null,
      words: body.split(/\\s+/).filter(Boolean).length,
      loremIpsum: /lorem ipsum/i.test(body),
      favicon: !!document.querySelector('link[rel~="icon"], link[rel="shortcut icon"]'),
      generator: meta('meta[name="generator"]'),
      jquery: (window.jQuery && window.jQuery.fn && window.jQuery.fn.jquery) || null,
    },
    height: Math.min(document.documentElement.scrollHeight, 20000),
  };
})()`;

type DomResult = { timing: AuditPass["timing"]; dom: AuditPass["dom"]; height: number };

/**
 * Decide se um pedido da página pode seguir (resolve DNS com cache). `allow` libera, além dos endereços públicos,
 * só o que ele aceitar: na comparação antes/depois (1B), a origem exata do servidor efêmero da demo.
 */
export function createRequestGuard(resolve: (host: string) => Promise<string[]> = async (host) => (await lookup(host, { all: true })).map((a) => a.address), allow?: (url: URL) => boolean) {
  const cache = new Map<string, Promise<boolean>>();
  return async (raw: string): Promise<boolean> => {
    let url: URL;
    try { url = new URL(raw); } catch { return false; }
    if (allow?.(url)) return true;
    if (url.protocol === "data:" || url.protocol === "blob:") return true;
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (net.isIP(host)) return !isPrivateAddress(host);
    let verdict = cache.get(host);
    if (!verdict) {
      verdict = resolve(host).then((addresses) => addresses.length > 0 && !addresses.some(isPrivateAddress), () => true /* DNS falhou: o próprio navegador também não vai conectar */);
      cache.set(host, verdict);
    }
    return verdict;
  };
}

export interface BrowserAuditOptions {
  timeoutMs?: number;
  /** Endereços liberados além dos públicos (ver `createRequestGuard`). */
  allow?: (url: URL) => boolean;
}

export async function runBrowserAudit(url: string, opts: BrowserAuditOptions = {}): Promise<BrowserAuditResult> {
  const found = await findBrowser();
  const empty = (reason: string): BrowserAuditResult => ({ executed: false, name: found?.source ?? null, reason, desktop: null, mobile: null, shots: {} });
  if (!found) return empty("nenhum Chrome ou Edge encontrado neste computador");
  const profile = await mkdtemp(path.join(tmpdir(), "sellora-audit-"));
  let child: ChildProcess | undefined;
  let cdp: Cdp | undefined;
  const deadline = setTimeout(() => void killBrowser(child, profile), opts.timeoutMs ?? 150_000);
  const shots: Record<string, Buffer> = {};
  try {
    const launched = await launch(found.path, profile);
    child = launched.child;
    cdp = await Cdp.connect(launched.endpoint);
    const session = cdp;
    const { targetId } = (await session.send("Target.createTarget", { url: "about:blank" })) as { targetId: string };
    const { sessionId } = (await session.send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
    const send = (method: string, params: object = {}) => session.send(method, params, sessionId);

    const allowed = createRequestGuard(undefined, opts.allow);
    let counters = { requests: 0, bytes: 0, imageBytes: 0, scriptBytes: 0, blockedPrivate: 0, mixedContent: 0, failed: 0 };
    const types = new Map<string, string>();
    let main: { status: number | null; url: string | null } = { status: null, url: null };
    let pageHttps = false;
    const errors = new Set<string>();

    session.on("Fetch.requestPaused", (params, from) => {
      if (from !== sessionId) return;
      const requestId = String(params.requestId);
      const requestUrl = String((params.request as { url: string }).url);
      void allowed(requestUrl).then((ok) => {
        if (ok) return send("Fetch.continueRequest", { requestId });
        counters.blockedPrivate++;
        return send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      }).catch(() => undefined);
    });
    session.on("Network.requestWillBeSent", (params, from) => {
      if (from !== sessionId) return;
      const req = params.request as { url: string };
      types.set(String(params.requestId), String(params.type ?? ""));
      if (pageHttps && req.url.startsWith("http://")) counters.mixedContent++;
    });
    session.on("Network.responseReceived", (params, from) => {
      if (from !== sessionId || params.type !== "Document" || main.status !== null) return;
      const response = params.response as { status: number; url: string };
      main = { status: response.status, url: response.url };
      pageHttps = response.url.startsWith("https://");
    });
    session.on("Network.loadingFinished", (params, from) => {
      if (from !== sessionId) return;
      const size = Number(params.encodedDataLength) || 0;
      const type = types.get(String(params.requestId));
      counters.requests++;
      counters.bytes += size;
      if (type === "Image") counters.imageBytes += size;
      if (type === "Script") counters.scriptBytes += size;
    });
    session.on("Network.loadingFailed", (params, from) => { if (from === sessionId && !params.canceled && params.blockedReason !== "inspector") counters.failed++; });
    session.on("Runtime.exceptionThrown", (params, from) => {
      if (from !== sessionId) return;
      const d = params.exceptionDetails as { text?: string; exception?: { description?: string } };
      errors.add(String(d?.exception?.description ?? d?.text ?? "erro").split("\n")[0].slice(0, 160));
    });

    for (const method of ["Page.enable", "Runtime.enable", "Network.enable"]) await send(method);
    await send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: VITALS });

    const runPass = async (viewport: typeof DESKTOP | typeof MOBILE, throttled: boolean): Promise<{ pass: AuditPass; height: number } | null> => {
      counters = { requests: 0, bytes: 0, imageBytes: 0, scriptBytes: 0, blockedPrivate: 0, mixedContent: 0, failed: 0 };
      types.clear();
      errors.clear();
      main = { status: null, url: null };
      pageHttps = false;
      await send("Network.clearBrowserCache");
      await send("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: viewport.mobile ? 2 : 1, mobile: viewport.mobile });
      await send("Emulation.setTouchEmulationEnabled", viewport.mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
      await send("Emulation.setCPUThrottlingRate", { rate: throttled ? 4 : 1 });
      await send("Network.emulateNetworkConditions", throttled ? MOBILE_NETWORK : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      const loaded = new Promise<void>((resolve) => {
        const stop = session.on("Page.loadEventFired", (_, from) => { if (from === sessionId) { stop(); resolve(); } });
        setTimeout(() => { stop(); resolve(); }, throttled ? 45_000 : 30_000);
      });
      await send("Page.navigate", { url });
      await loaded;
      await new Promise((r) => setTimeout(r, throttled ? 3500 : 2000));
      const evaluated = (await send("Runtime.evaluate", { expression: DOM_SCRIPT, returnByValue: true })) as { result?: { value?: DomResult } };
      const value = evaluated.result?.value;
      if (!value) return null;
      return {
        pass: { viewport: { ...viewport }, throttled, status: main.status, finalUrl: main.url, timing: value.timing, network: { ...counters }, dom: value.dom, jsErrors: [...errors].slice(0, 10) },
        height: value.height,
      };
    };

    const shot = async (name: string, clip: { width: number; height: number; scale: number } | null) => {
      const data = (await send("Page.captureScreenshot", clip ? { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, ...clip } } : { format: "png" })) as { data: string };
      shots[name] = Buffer.from(data.data, "base64");
    };

    const desktop = await runPass(DESKTOP, false);
    if (desktop) {
      await shot("desktop", null);
      await shot("desktop-full", { width: DESKTOP.width, height: Math.min(desktop.height, 7000), scale: 0.5 }).catch(() => undefined);
    }
    const mobile = await runPass(MOBILE, true);
    if (mobile) await shot("mobile", null);
    await send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => undefined);
    if (!desktop && !mobile) return empty("a página não pôde ser lida no navegador");
    return { executed: true, name: found.source, reason: null, desktop: desktop?.pass ?? null, mobile: mobile?.pass ?? null, shots };
  } catch (error) {
    return empty(error instanceof Error ? error.message : "auditoria no navegador interrompida");
  } finally {
    clearTimeout(deadline);
    cdp?.close();
    await killBrowser(child, profile);
    await new Promise((r) => setTimeout(r, 300));
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
  }
}
