import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditPass, AuditReport } from "./types";

const site = vi.hoisted(() => ({ checkSite: vi.fn(), safeFetch: vi.fn() }));
vi.mock("../prospecting/site-check", async (original) => ({ ...(await original<typeof import("../prospecting/site-check")>()), ...site }));

const { buildChecks } = await import("./scoring");
const { compareChecks, NOT_COMPARABLE } = await import("./compare");
const { createRequestGuard } = await import("./browser");
const { serveDemoSite } = await import("./demo-server");
const { listComparisons, readComparison, readComparisonShot, runComparison } = await import("./comparison");
const { runAudit } = await import("./service");
const { writeSite, sitesRoot } = await import("../demos/v6/store");

const now = new Date("2026-12-03T12:00:00Z");

function pass(over: { timing?: Partial<AuditPass["timing"]>; network?: Partial<AuditPass["network"]>; dom?: Partial<AuditPass["dom"]>; mobile?: boolean; finalUrl?: string } = {}): AuditPass {
  const mobile = over.mobile ?? true;
  return {
    viewport: mobile ? { width: 390, height: 844, mobile: true } : { width: 1440, height: 900, mobile: false },
    throttled: mobile,
    status: 200,
    finalUrl: over.finalUrl ?? "https://exemplo.com.br/",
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

const http: AuditReport["http"] = { reachable: true, status: 200, https: false, redirectsToHttps: null, error: null, blocked: false, robotsTxt: false, sitemap: false, freeHost: null };
const noHosting: AuditReport["http"] = { reachable: false, status: null, https: false, redirectsToHttps: null, error: null, blocked: false, robotsTxt: null, sitemap: null, freeHost: null };
/** Site atual fraco: lento, sem viewport, rola para o lado, sem contato direto, rodapé antigo e texto de modelo. */
const oldSite = () => pass({ timing: { lcpMs: 6200, cls: 0.31, ttfbMs: 2100 }, network: { bytes: 5_500_000, imageBytes: 4_000_000, requests: 140 }, dom: { viewportMeta: null, overflowPx: 380, telLinks: 0, whatsappLinks: 0, ctaAboveFold: [], copyrightYear: 2019, metaDescription: null, loremIpsum: true, smallText: 30 } });
/** Demo: rápida, marcada noindex de propósito, sem hospedagem. */
const demoPass = (mobile = true) => pass({ mobile, finalUrl: "http://127.0.0.1:5000/index.html", timing: { lcpMs: 1400, ttfbMs: 160 }, network: { bytes: 480_000 }, dom: { noindex: true, smallText: 4 } });

describe("comparação de itens (antes × demo)", () => {
  it("compara só o que foi medido igual e explica o resto", () => {
    const before = buildChecks(http, null, oldSite(), now);
    const after = buildChecks(noHosting, null, demoPass(), now);
    const { rows, comparable, facts } = compareChecks({ checks: before, measured: true }, { checks: after, measured: true });
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    // Itens de hospedagem e de natureza da demo ficam fora, com o motivo.
    for (const id of ["ttfb", "noindex", "online", "https", "sitemap"]) {
      expect(byId[id]?.comparable, id).toBe(false);
      expect(byId[id]?.note, id).toBe(NOT_COMPARABLE[id]);
    }
    expect(byId.https.after).toBeNull();
    expect(byId.noindex.after?.status).toBe("fail");

    // Itens medidos igual: mudança calculada pelo status, ressalva onde a demo foi servida localmente.
    expect(byId.lcp).toMatchObject({ comparable: true, change: "better", before: { value: "6,2 s" }, after: { value: "1,4 s" } });
    expect(byId.lcp.note).toMatch(/servida por este computador/);
    expect(byId.viewport.change).toBe("better");
    expect(byId.lorem).toMatchObject({ comparable: true, change: "better", after: { status: "pass" } });

    // As notas usam o mesmo conjunto de itens dos dois lados.
    expect(comparable.count).toBe(rows.filter((r) => r.comparable).length);
    expect(comparable.before!.overall!).toBeLessThan(40);
    expect(comparable.after.overall!).toBeGreaterThan(85);

    expect(facts[0]).toBe("No celular (4G simulado), o conteúdo principal aparece em 6,2 s no site atual e em 1,4 s na demo.");
    expect(facts).toContain("O site atual não é configurado para celular; a demo é.");
    expect(facts.length).toBeLessThanOrEqual(6);
    expect(facts.join(" ")).not.toMatch(/HTTPS|servidor demora|noindex/);
  });

  it("não afirma ausência de problema quando a demo só melhorou para atenção", () => {
    const before = buildChecks(http, null, pass({ dom: { smallText: 30 } }), now);
    const after = buildChecks(noHosting, null, pass({ dom: { smallText: 4 } }), now);
    const { rows, facts } = compareChecks({ checks: before, measured: true }, { checks: after, measured: true });
    expect(rows.find((r) => r.id === "small-text")).toMatchObject({ change: "better", after: { status: "warn" } });
    const fact = facts.find((f) => f.includes("12px"));
    expect(fact).toBe("Texto legível no celular: 30 trechos com menos de 12px no site atual; 4 trechos com menos de 12px na demo.");
  });

  it("fato do h1 cita o título da demo só quando ela tem um único h1", () => {
    const before = buildChecks(http, null, pass({ dom: { h1: [] } }), now);
    const one = compareChecks({ checks: before, measured: true }, { checks: buildChecks(noHosting, null, pass({ dom: { h1: ["Comida de cantina"] } }), now), measured: true });
    expect(one.facts).toContain('O site atual não tem título principal (h1); o da demo é "Comida de cantina".');
    const two = compareChecks({ checks: before, measured: true }, { checks: buildChecks(noHosting, null, pass({ dom: { h1: ["A", "B"] } }), now), measured: true });
    expect(two.facts).toContain('Título principal (h1): nenhum no site atual; 2: "A" na demo.');
  });

  it("registra piora da demo e não gera fato para ela", () => {
    const before = buildChecks(http, null, pass(), now);
    const after = buildChecks(noHosting, null, pass({ timing: { lcpMs: 5200 } }), now);
    const { rows, facts } = compareChecks({ checks: before, measured: true }, { checks: after, measured: true });
    expect(rows.find((r) => r.id === "lcp")?.change).toBe("worse");
    expect(facts.some((f) => f.includes("5,2 s"))).toBe(false);
  });

  it("sem site atual: nada é comparado e a nota da demo ignora itens de hospedagem", () => {
    const after = buildChecks(noHosting, null, demoPass(), now);
    const { rows, comparable, facts } = compareChecks(null, { checks: after, measured: true });
    expect(rows.every((r) => !r.comparable && r.change === null)).toBe(true);
    expect(comparable.before).toBeNull();
    expect(comparable.after.overall).toBeGreaterThan(85);
    expect(facts).toEqual([]);
  });

  it("mudança de faixa dentro da margem de medição não vira melhora nem fato", () => {
    // 2,6 s (atenção) → 2,4 s (ok): cruza o limite de 2,5 s por 0,2 s, menos que a margem de 0,3 s.
    const beforePass = pass({ timing: { lcpMs: 2600 } });
    const afterPass = pass({ timing: { lcpMs: 2400 } });
    const { rows, facts } = compareChecks(
      { checks: buildChecks(http, null, beforePass, now), measured: true, mobile: beforePass },
      { checks: buildChecks(noHosting, null, afterPass, now), measured: true, mobile: afterPass },
    );
    const lcp = rows.find((r) => r.id === "lcp")!;
    expect(lcp.before?.status).toBe("warn");
    expect(lcp.after?.status).toBe("pass");
    expect(lcp).toMatchObject({ comparable: false, change: null });
    expect(lcp.note).toMatch(/margem de uma medição \(0,3 s/);
    expect(facts.some((f) => f.includes("conteúdo principal"))).toBe(false);
  });

  it("diferença real continua valendo com a margem ligada", () => {
    const beforePass = pass({ timing: { lcpMs: 6200 } });
    const afterPass = pass({ timing: { lcpMs: 1800 } });
    const { rows, facts } = compareChecks(
      { checks: buildChecks(http, null, beforePass, now), measured: true, mobile: beforePass },
      { checks: buildChecks(noHosting, null, afterPass, now), measured: true, mobile: afterPass },
    );
    expect(rows.find((r) => r.id === "lcp")).toMatchObject({ comparable: true, change: "better" });
    expect(facts.some((f) => f.includes("6,2 s") && f.includes("1,8 s"))).toBe(true);
  });

  it("item não medido de um lado fica fora com o motivo", () => {
    const before = buildChecks(http, null, oldSite(), now);
    const after = buildChecks(noHosting, null, pass({ timing: { lcpMs: null } }), now);
    const row = compareChecks({ checks: before, measured: true }, { checks: after, measured: true }).rows.find((r) => r.id === "lcp");
    expect(row).toMatchObject({ comparable: false, change: null, note: "Não medido na demo." });
  });
});

describe("filtro de pedidos com origem liberada", () => {
  it("libera só a origem exata da demo; o resto da máquina continua bloqueado", async () => {
    const guard = createRequestGuard(async () => ["93.184.216.34"], (url) => url.origin === "http://127.0.0.1:5123");
    expect(await guard("http://127.0.0.1:5123/index.html")).toBe(true);
    expect(await guard("http://127.0.0.1:5123/assets/hero.webp")).toBe(true);
    for (const bad of ["http://127.0.0.1:3187/api/backups", "http://127.0.0.1:5124/index.html", "http://localhost:5123/index.html", "https://127.0.0.1:5123/", "file:///C:/Windows/win.ini"]) {
      expect(await guard(bad), bad).toBe(false);
    }
    expect(await guard("https://fonts.googleapis.com/css2?family=Fraunces")).toBe(true);
  });
});

describe("servidor temporário e serviço de comparação", () => {
  let dir: string;
  let siteId: string;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "sellora-compare-test-"));
    vi.stubEnv("SELLORA_DATA_DIR", dir);
    siteId = randomUUID();
    await writeSite(siteId, new Map([
      ["index.html", Buffer.from('<!doctype html><html lang="pt-BR"><head><title>Demo</title><link rel="stylesheet" href="styles.css"></head><body><h1>Demo</h1></body></html>')],
      ["styles.css", Buffer.from("body{margin:0}")],
    ]), { "brief.json": "{}" });
    site.checkSite.mockResolvedValue({ url: "http://exemplo.com.br", finalUrl: "https://exemplo.com.br/", reachable: true, httpStatus: 200, https: true, hasViewport: true, title: "x", copyrightYear: null, hasPhoneLink: true, freeHost: null, blocked: false, scriptRendered: false, error: null, checkedAt: now.toISOString() });
    site.safeFetch.mockImplementation(async (url: string) => ({ status: 404, finalUrl: url, html: "", isHtml: true }));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it("serve só os arquivos do manifesto, conferidos, com os cabeçalhos da rota /sites/", async () => {
    const server = (await serveDemoSite(siteId))!;
    try {
      expect(server.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      const index = await fetch(server.entry);
      expect(index.status).toBe(200);
      expect(index.headers.get("content-security-policy")).toContain(`script-src 'self' http://${server.origin.slice(7)}`);
      expect(index.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      expect(await (await fetch(`${server.origin}/`)).text()).toContain("<h1>Demo</h1>");
      expect((await fetch(`${server.origin}/styles.css`)).headers.get("content-type")).toContain("text/css");
      for (const bad of ["/../meta/manifest.json", "/%2e%2e/meta/brief.json", "/nao-existe.html", "/meta/manifest.json"]) {
        expect((await fetch(server.origin + bad)).status, bad).toBe(404);
      }
      expect((await fetch(server.entry, { method: "POST" })).status).toBe(405);
      // Arquivo alterado depois de gravado não é servido (SHA-256 diferente do manifesto).
      await writeFile(path.join(sitesRoot(), siteId, "files", "styles.css"), "body{color:red}");
      expect((await fetch(`${server.origin}/styles.css`)).status).toBe(404);
    } finally {
      await server.close();
    }
    expect(await serveDemoSite(randomUUID())).toBeNull();
    expect(await serveDemoSite("../../etc")).toBeNull();
  });

  it("mede a demo pelo servidor temporário, reaproveita a auditoria recente e grava o relatório", async () => {
    const auditBrowser = vi.fn().mockResolvedValue({ executed: true, name: "Edge", reason: null, desktop: oldSite(), mobile: oldSite(), shots: { desktop: png, mobile: png } });
    const before = await runAudit({ url: "exemplo.com.br", leadId: "lead-1" }, { browser: auditBrowser, now: () => now });

    const seen: { status: number; allowed: boolean; other: boolean }[] = [];
    const browser = vi.fn(async (url: string, opts: { allow?: (u: URL) => boolean }) => {
      // Enquanto a medição roda, a demo responde pela origem liberada; nenhuma outra origem local é liberada.
      seen.push({ status: (await fetch(url)).status, allowed: !!opts.allow?.(new URL(url)), other: !!opts.allow?.(new URL("http://127.0.0.1:3187/api/backups")) });
      return { executed: true, name: "Edge", reason: null, desktop: demoPass(false), mobile: demoPass(), shots: { desktop: png, mobile: png } };
    });
    const audit = vi.fn();
    const report = await runComparison({ siteId, leadId: "lead-1", url: "http://exemplo.com.br" }, { browser, audit, now: () => new Date(now.getTime() + 3_600_000) });

    expect(audit).not.toHaveBeenCalled();
    expect(browser).toHaveBeenCalledTimes(1);
    expect(browser.mock.calls[0][0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/index\.html$/);
    expect(seen).toEqual([{ status: 200, allowed: true, other: false }]);
    // Depois da medição o servidor temporário é fechado.
    await expect(fetch(browser.mock.calls[0][0])).rejects.toThrow();

    expect(report.before).toMatchObject({ auditId: before.id, reused: true, browser: { executed: true } });
    expect(report.demo.checks.some((c) => c.id === "https" || c.id === "online")).toBe(false);
    expect(report.comparable.after.overall!).toBeGreaterThan(report.comparable.before!.overall!);
    expect(report.facts.length).toBeGreaterThan(0);
    expect(report.limitations.join(" ")).toMatch(/conceito/);
    expect(report.demo.shots.map((s) => s.name).sort()).toEqual(["desktop.webp", "mobile.webp"]);

    expect((await readComparison(report.id)).id).toBe(report.id);
    expect((await readComparisonShot(report.id, "mobile.webp")).type).toBe("image/webp");
    await expect(readComparisonShot(report.id, "../report.json")).rejects.toThrow(/não encontrada/);
    expect(await listComparisons({ leadId: "lead-1", siteId })).toHaveLength(1);
    expect(await listComparisons({ siteId: randomUUID() })).toHaveLength(0);
    expect((await readdir(path.join(dir, "comparisons"))).some((n) => n.endsWith(".tmp"))).toBe(false);
  });

  it("auditoria antiga ou pedido de nova medição audita o site atual de novo", async () => {
    const auditBrowser = vi.fn().mockResolvedValue({ executed: true, name: "Edge", reason: null, desktop: oldSite(), mobile: oldSite(), shots: {} });
    await runAudit({ url: "exemplo.com.br", leadId: "lead-1" }, { browser: auditBrowser, now: () => now });
    const browser = vi.fn().mockResolvedValue({ executed: true, name: "Edge", reason: null, desktop: demoPass(false), mobile: demoPass(), shots: {} });
    const fresh = vi.fn((input: { url: string; leadId?: string | null }) => runAudit(input, { browser: auditBrowser, now: () => now }));

    await runComparison({ siteId, leadId: "lead-1", url: "exemplo.com.br", freshBefore: true }, { browser, audit: fresh, now: () => now });
    expect(fresh).toHaveBeenCalledTimes(1);
    const eightDaysLater = new Date(now.getTime() + 8 * 86_400_000);
    const report = await runComparison({ siteId, leadId: "lead-1", url: "exemplo.com.br" }, { browser, audit: fresh, now: () => eightDaysLater });
    expect(fresh).toHaveBeenCalledTimes(2);
    expect(report.before?.reused).toBe(false);
  });

  it("sem site cadastrado mede só a demo; demo inexistente não gasta medição", async () => {
    const browser = vi.fn().mockResolvedValue({ executed: true, name: "Edge", reason: null, desktop: demoPass(false), mobile: demoPass(), shots: {} });
    const audit = vi.fn();
    const alone = await runComparison({ siteId, leadId: "lead-2", url: null }, { browser, audit, now: () => now });
    expect(alone.before).toBeNull();
    expect(alone.comparable.before).toBeNull();
    expect(alone.limitations.join(" ")).toMatch(/não tem site cadastrado/);

    await expect(runComparison({ siteId: randomUUID(), url: "exemplo.com.br" }, { browser, audit })).rejects.toMatchObject({ status: 404 });
    await expect(runComparison({ siteId: "nao-e-uuid", url: "exemplo.com.br" }, { browser, audit })).rejects.toMatchObject({ status: 400 });
    expect(audit).not.toHaveBeenCalled();
    expect(browser).toHaveBeenCalledTimes(1);
  });
});
