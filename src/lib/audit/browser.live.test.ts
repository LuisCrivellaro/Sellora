import { describe, expect, it } from "vitest";
import { runBrowserAudit } from "./browser";

/**
 * Auditoria real num site público, com Chrome/Edge instalado e internet. Pulado por padrão.
 * SELLORA_LIVE_AUDIT=https://www.wikipedia.org npx vitest run src/lib/audit/browser.live.test.ts
 */
const url = process.env.SELLORA_LIVE_AUDIT;

describe.skipIf(!url)("auditoria em navegador real", () => {
  it("mede computador e celular e tira capturas", { timeout: 180_000 }, async () => {
    const result = await runBrowserAudit(url!);
    console.log(JSON.stringify({ ...result, shots: Object.fromEntries(Object.entries(result.shots).map(([k, v]) => [k, v.length])) }, null, 2));
    expect(result.executed).toBe(true);
    expect(result.mobile?.status).toBeLessThan(400);
    expect(result.mobile?.timing.ttfbMs).not.toBeNull();
    expect(Object.keys(result.shots)).toEqual(expect.arrayContaining(["desktop", "mobile"]));
  });
});
