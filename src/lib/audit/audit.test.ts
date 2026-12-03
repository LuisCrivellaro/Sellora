import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditPass, AuditReport } from "./types";

const site = vi.hoisted(() => ({ checkSite: vi.fn(), safeFetch: vi.fn() }));
vi.mock("../prospecting/site-check", async (original) => ({ ...(await original<typeof import("../prospecting/site-check")>()), ...site }));

const { buildChecks, scoreChecks, limitationsFor } = await import("./scoring");
const { createRequestGuard } = await import("./browser");
const { listAudits, normalizeAuditUrl, readAudit, readAuditShot, runAudit } = await import("./service");

const now = new Date("2026-12-03T12:00:00Z");

function pass(over: { timing?: Partial<AuditPass["timing"]>; network?: Partial<AuditPass["network"]>; dom?: Partial<AuditPass["dom"]>; mobile?: boolean } = {}): AuditPass {
  const mobile = over.mobile ?? true;
  return {
    viewport: mobile ? { width: 390, height: 844, mobile: true } : { width: 1440, height: 900, mobile: false },
    throttled: mobile,
    status: 200,
    finalUrl: "https://exemplo.com.br/",
    timing: { ttfbMs: 400, fcpMs: 1200, lcpMs: 2000, domContentLoadedMs: 1500, loadMs: 2500, cls: 0.02, ...over.timing },
    network: { requests: 30, bytes: 900_000, imageBytes: 400_000, scriptBytes: 200_000, blockedPrivate: 0, mixedContent: 0, failed: 0, ...over.network },
    dom: {
      title: "Padaria Teste Sellora | Pães artesanais em Campinas", metaDescription: "Pães artesanais, cafés e encomendas em Campinas. Peça pelo WhatsApp e retire na loja do Cambuí.", lang: "pt-BR",
      viewportMeta: "width=device-width, initial-scale=1", canonical: true, noindex: false, h1: ["Pães artesanais em Campinas"], ogTitle: true, jsonLdTypes: ["Bakery", "LocalBusiness"],
      images: 6, imagesWithoutAlt: 0, brokenImages: 0, overflowPx: 0, smallText: 0, smallTaps: 1, telLinks: 1, whatsappLinks: 2, mailtoLinks: 1, mapsLinks: 1, forms: 0,
      ctaAboveFold: ["Pedir no WhatsApp"], copyrightYear: 2026, words: 600, loremIpsum: false, favicon: true, generator: null, jquery: null, ...over.dom,
    },
    jsErrors: [],
  };
}

const goodHttp: AuditReport["http"] = { reachable: true, status: 200, https: true, redirectsToHttps: true, error: null, blocked: false, robotsTxt: true, sitemap: true, freeHost: null };

describe("pontuação da auditoria", () => {
  it("site bom tira nota alta e não gera frases comerciais", () => {
    const checks = buildChecks(goodHttp, pass({ mobile: false }), pass(), now);
    const { scores, overall } = scoreChecks(checks);
    expect(overall).toBeGreaterThanOrEqual(95);
    expect(Object.values(scores).every((s) => s === null || s >= 90)).toBe(true);
    expect(checks.filter((c) => c.pitch)).toEqual([]);
  });

  it("site lento, sem HTTPS, sem viewport e sem contato gera falhas com evidência medida", () => {
    const slow = pass({ timing: { lcpMs: 6200, cls: 0.31, ttfbMs: 2100 }, network: { bytes: 5_500_000, imageBytes: 4_000_000, requests: 140 }, dom: { viewportMeta: null, overflowPx: 380, telLinks: 0, whatsappLinks: 0, ctaAboveFold: [], copyrightYear: 2019, metaDescription: null } });
    const checks = buildChecks({ ...goodHttp, https: false, redirectsToHttps: null }, null, slow, now);
    const byId = Object.fromEntries(checks.map((c) => [c.id, c]));
    expect(byId.lcp).toMatchObject({ status: "fail", value: "6,2 s" });
    expect(byId.lcp.pitch).toContain("6,2 s");
    expect(byId.https.status).toBe("fail");
    expect(byId.viewport.status).toBe("fail");
    expect(byId["contact-link"].status).toBe("fail");
    expect(byId["cta-fold"].status).toBe("fail");
    expect(byId.updated).toMatchObject({ status: "fail", value: "© 2019" });
    expect(byId.weight.pitch).toContain("imagens");
    const { scores, overall } = scoreChecks(checks);
    expect(scores.performance).toBe(0);
    expect(overall).toBeLessThan(45);
  });

  it("sem navegador: itens da página ficam desconhecidos e fora da nota", () => {
    const checks = buildChecks(goodHttp, null, null, now);
    expect(checks.find((c) => c.id === "lcp")?.status).toBe("unknown");
    const { scores } = scoreChecks(checks);
    expect(scores.performance).toBeNull();
    expect(scores.technical).toBe(100);
    expect(limitationsFor(goodHttp, { executed: false, name: null, reason: "sem Chrome" }, null).join(" ")).toMatch(/sem Chrome/);
  });

  it("site fora do ar conta como falha técnica com o motivo", () => {
    const checks = buildChecks({ ...goodHttp, reachable: false, status: null, https: false, redirectsToHttps: null, error: "certificado HTTPS inválido", sitemap: null, robotsTxt: null }, null, null, now);
    expect(checks.find((c) => c.id === "online")).toMatchObject({ status: "fail", value: "certificado HTTPS inválido" });
  });

  it("viewport só com initial-scale=1 conta como configurado para celular", () => {
    const status = (viewportMeta: string | null) => buildChecks(goodHttp, null, pass({ dom: { viewportMeta } }), now).find((c) => c.id === "viewport")?.status;
    expect(status("initial-scale=1,user-scalable=yes")).toBe("pass");
    expect(status("width=1024")).toBe("fail");
    expect(status(null)).toBe("fail");
  });

  it("só WhatsApp por telefone (sem wa.me) é aviso, não falha", () => {
    const checks = buildChecks(goodHttp, null, pass({ dom: { whatsappLinks: 0, telLinks: 2 } }), now);
    expect(checks.find((c) => c.id === "contact-link")?.status).toBe("warn");
  });
});

describe("filtro de pedidos da página auditada", () => {
  it("bloqueia rede interna, localhost e esquemas estranhos; libera domínios públicos", async () => {
    const guard = createRequestGuard(async (host) => (host === "interno.exemplo.com" ? ["192.168.0.10"] : ["93.184.216.34"]));
    expect(await guard("https://exemplo.com.br/a.css")).toBe(true);
    expect(await guard("data:image/png;base64,AAAA")).toBe(true);
    for (const bad of ["http://127.0.0.1:3187/api/backups", "http://localhost/x", "http://10.0.0.1/", "http://[::1]/", "https://interno.exemplo.com/", "file:///etc/passwd", "chrome://settings"]) {
      expect(await guard(bad), bad).toBe(false);
    }
  });
});

describe("serviço de auditoria", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "sellora-audit-test-"));
    vi.stubEnv("SELLORA_DATA_DIR", dir);
    site.checkSite.mockResolvedValue({ url: "http://exemplo.com.br", finalUrl: "https://exemplo.com.br/", reachable: true, httpStatus: 200, https: true, hasViewport: true, title: "x", copyrightYear: null, hasPhoneLink: true, freeHost: null, blocked: false, scriptRendered: false, error: null, checkedAt: now.toISOString() });
    site.safeFetch.mockImplementation(async (url: string) => ({ status: url.endsWith("sitemap.xml") ? 404 : 200, finalUrl: url.replace("http://", "https://"), html: url.endsWith("robots.txt") ? "Sitemap: https://exemplo.com.br/wp-sitemap.xml" : "", isHtml: true }));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  // PNG 1×1 válido.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

  it("grava relatório, capturas e lista por lead", async () => {
    const browser = vi.fn().mockResolvedValue({ executed: true, name: "Chrome", reason: null, desktop: pass({ mobile: false }), mobile: pass(), shots: { desktop: png, mobile: png } });
    const report = await runAudit({ url: "exemplo.com.br", leadId: "lead-1" }, { browser, now: () => now });
    expect(browser).toHaveBeenCalledWith("https://exemplo.com.br/");
    expect(report.http).toMatchObject({ https: true, redirectsToHttps: true, robotsTxt: true, sitemap: true });
    expect(report.overall).toBeGreaterThan(90);
    expect(report.shots.map((s) => s.name).sort()).toEqual(["desktop.webp", "mobile.webp"]);
    expect((await readAudit(report.id)).id).toBe(report.id);
    expect((await readAuditShot(report.id, "mobile.webp")).type).toBe("image/webp");
    await expect(readAuditShot(report.id, "../report.json")).rejects.toThrow(/não encontrada/);
    expect(await listAudits({ leadId: "lead-1" })).toHaveLength(1);
    expect(await listAudits({ leadId: "outro" })).toHaveLength(0);
    expect((await readdir(path.join(dir, "audits"))).some((n) => n.endsWith(".tmp"))).toBe(false);
  });

  it("site fora do ar não abre o navegador e registra o motivo", async () => {
    site.checkSite.mockResolvedValueOnce({ url: "http://fora.example", finalUrl: null, reachable: false, httpStatus: null, https: false, hasViewport: null, title: null, copyrightYear: null, hasPhoneLink: null, freeHost: null, blocked: false, scriptRendered: false, error: "domínio não encontrado (DNS)", checkedAt: now.toISOString() });
    const browser = vi.fn();
    const report = await runAudit({ url: "http://fora.example" }, { browser, now: () => now });
    expect(browser).not.toHaveBeenCalled();
    expect(report.browser.executed).toBe(false);
    expect(report.checks.find((c) => c.id === "online")?.status).toBe("fail");
  });

  it("recusa endereços inválidos", () => {
    expect(() => normalizeAuditUrl("")).toThrow();
    expect(() => normalizeAuditUrl("ftp://x.com")).toThrow();
    expect(() => normalizeAuditUrl("javascript:alert(1)")).toThrow();
    expect(normalizeAuditUrl("padaria.com.br/#topo")).toBe("http://padaria.com.br/");
    expect(normalizeAuditUrl("padaria.com.br:8080")).toBe("http://padaria.com.br:8080/");
  });
});
