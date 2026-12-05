import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { goodSite } from "../demos/v6/fixtures/sites";
import { writeSite } from "../demos/v6/store";
import { runComparison } from "./comparison";

/**
 * Comparação real com Edge/Chrome instalado: uma demo de fixture (nenhuma geração, nenhum crédito) medida pelo
 * motor da auditoria no servidor temporário. Pulado por padrão.
 *   SELLORA_LIVE_COMPARE=1 npx vitest run src/lib/audit/comparison.live.test.ts
 *   SELLORA_LIVE_COMPARE=https://www.wikipedia.org … (mede também esse site como "antes")
 */
const live = process.env.SELLORA_LIVE_COMPARE;

describe.skipIf(!live)("comparação antes/depois em navegador real", () => {
  it("mede a demo com o mesmo 4G simulado e sem bloquear os arquivos dela", { timeout: 400_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sellora-compare-live-"));
    vi.stubEnv("SELLORA_DATA_DIR", dir);
    try {
      const { default: sharp } = await import("sharp");
      const hero = await sharp({ create: { width: 800, height: 1000, channels: 3, background: "#8a2f1c" } }).webp({ quality: 70 }).toBuffer();
      const code = goodSite({ phone: true });
      const html = code.html.replaceAll("{{WHATSAPP_LINK}}", "https://wa.me/5516999990000").replaceAll("{{PHONE_DISPLAY}}", "(16) 99999-0000").replace("</head>", '<meta name="robots" content="noindex"></head>');
      const siteId = randomUUID();
      await writeSite(siteId, new Map([["index.html", Buffer.from(html)], ["styles.css", Buffer.from(code.css)], ["script.js", Buffer.from(code.js ?? "")], ["assets/hero.webp", hero]]), { "brief.json": "{}" });

      const report = await runComparison({ siteId, leadId: "lead-live", url: live!.startsWith("http") ? live : null });
      const mobile = report.demo.mobile!;
      console.log(JSON.stringify({ before: report.before, comparable: report.comparable, facts: report.facts, demoTiming: mobile.timing, demoNetwork: mobile.network, rows: report.rows.map((r) => [r.id, r.before?.value ?? "—", r.after?.value ?? "—", r.comparable, r.change]) }, null, 2));

      expect(report.demo.browser).toMatchObject({ executed: true, reason: null });
      expect(mobile.status).toBe(200);
      // O 4G simulado vale para o servidor local: cada pedido passa pelos 150 ms de latência.
      expect(mobile.timing.ttfbMs!).toBeGreaterThanOrEqual(140);
      // HTML, CSS, JS e imagem da demo passam pelo filtro; nada interno foi pedido.
      expect(mobile.network.blockedPrivate).toBe(0);
      expect(mobile.dom.brokenImages).toBe(0);
      expect(mobile.dom.noindex).toBe(true);
      expect(report.rows.find((r) => r.id === "noindex")?.comparable).toBe(false);
      expect(report.demo.shots.map((s) => s.name)).toEqual(expect.arrayContaining(["desktop.webp", "mobile.webp"]));
    } finally {
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("\"Ver como chegar\" conta como ação na primeira tela do celular", { timeout: 400_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sellora-compare-live-"));
    vi.stubEnv("SELLORA_DATA_DIR", dir);
    try {
      const { default: sharp } = await import("sharp");
      const hero = await sharp({ create: { width: 800, height: 1000, channels: 3, background: "#8a2f1c" } }).webp({ quality: 70 }).toBuffer();
      // Sem telefone válido, a fixture usa "Ver como chegar" (mapa) como ação principal.
      const code = goodSite({ phone: false });
      const html = code.html.replaceAll("{{MAPS_LINK}}", "https://www.google.com/maps/search/?api=1&query=Cantina").replace("</head>", '<meta name="robots" content="noindex"></head>');
      const siteId = randomUUID();
      await writeSite(siteId, new Map([["index.html", Buffer.from(html)], ["styles.css", Buffer.from(code.css)], ["script.js", Buffer.from(code.js ?? "")], ["assets/hero.webp", hero]]), { "brief.json": "{}" });
      const report = await runComparison({ siteId, leadId: "lead-live-mapa", url: null });
      expect(report.demo.mobile!.dom.ctaAboveFold.some((t) => /como chegar/i.test(t))).toBe(true);
      expect(report.rows.find((r) => r.id === "cta-fold")?.after?.status).toBe("pass");
    } finally {
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
