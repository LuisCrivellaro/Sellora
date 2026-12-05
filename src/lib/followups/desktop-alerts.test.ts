import { describe, expect, it } from "vitest";
import { COOLDOWN_MS, MAX_PER_CHECK, pendingDesktopAlerts, pruneNotified, type DesktopAlertPrefs } from "./desktop-alerts";
import type { Notice } from "./notices";

const NOW = new Date("2026-12-05T12:00:00Z");
const notice = (key: string, urgent = true): Notice => ({ key, kind: "next_action", title: key, detail: "", href: "/leads", urgent, since: "2026-12-01", leadId: null });
const prefs = (over: Partial<DesktopAlertPrefs> = {}): DesktopAlertPrefs => ({ enabled: true, notified: {}, lastShownAt: null, ...over });

describe("avisos pelo sistema operacional", () => {
  it("desligado por padrão: nada é mostrado", () => {
    expect(pendingDesktopAlerts([notice("a")], prefs({ enabled: false }), NOW)).toEqual([]);
  });

  it("só urgentes, cada chave uma vez, no máximo 3 por vez", () => {
    const list = [notice("a"), notice("b", false), notice("c"), notice("d"), notice("e")];
    expect(pendingDesktopAlerts(list, prefs(), NOW).map((n) => n.key)).toEqual(["a", "c", "d"]);
    expect(MAX_PER_CHECK).toBe(3);
    expect(pendingDesktopAlerts(list, prefs({ notified: { a: NOW.toISOString(), c: NOW.toISOString() } }), NOW).map((n) => n.key)).toEqual(["d", "e"]);
  });

  it("depois de um lote espera o intervalo, para não virar cascata", () => {
    const list = [notice("a"), notice("b")];
    const shownAt = new Date(NOW.getTime() - COOLDOWN_MS + 60_000).toISOString();
    expect(pendingDesktopAlerts(list, prefs({ lastShownAt: shownAt }), NOW)).toEqual([]);
    const later = new Date(NOW.getTime() - COOLDOWN_MS - 1).toISOString();
    expect(pendingDesktopAlerts(list, prefs({ lastShownAt: later }), NOW)).toHaveLength(2);
  });

  it("esquece chaves antigas que já não estão no sino e mantém as atuais", () => {
    const old = new Date(NOW.getTime() - 100 * 86_400_000).toISOString();
    expect(pruneNotified({ atual: old, sumiu: old, recente: NOW.toISOString() }, ["atual"], NOW)).toEqual({ atual: old, recente: NOW.toISOString() });
  });
});
