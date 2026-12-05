/**
 * Verificação de segurança da janela do Electron (Fase 3F), contra o build desktop local
 * (`npm run desktop:build` antes; usa .desktop-web) e o Electron do node_modules, em perfil temporário.
 *
 * Confere, na janela real: navegação para fora recusada (inclusive por redirecionamento do servidor),
 * window.open interno vira janela do app, https externo vai para o navegador do sistema (interceptado
 * aqui: nada é aberto de verdade), protocolos perigosos negados, permissões fora da lista negadas,
 * <webview> nunca anexado e Node inacessível no renderer.
 *
 * Uso: node desktop/verify-security.mjs   (feche o Sellora antes: a porta 3187 precisa estar livre)
 */
import { _electron as electron } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const profile = await mkdtemp(path.join(tmpdir(), "sellora-security-qa-"));
const env = { ...process.env, SELLORA_CLAW3D_DIR: path.join(profile, "sem-claw3d") };
delete env.ELECTRON_RUN_AS_NODE;

const app = await electron.launch({ args: [path.join(root, "desktop", "main.mjs"), `--user-data-dir=${profile}`], cwd: root, env, timeout: 120_000 });
let failed = false;
const pass = (message) => console.log(`PASS ${message}`);
try {
  // Intercepta o navegador do sistema antes de qualquer clique: nada sai deste computador.
  await app.evaluate(({ shell }) => {
    globalThis.__opened = [];
    shell.openExternal = async (url) => {
      globalThis.__opened.push(url);
    };
  });
  const page = await app.firstWindow({ timeout: 120_000 });
  await page.waitForURL(/127\.0\.0\.1:3187\//, { timeout: 120_000 });
  await page.waitForLoadState("domcontentloaded");
  const origin = new URL(page.url()).origin;
  const windows = async () => (await app.windows()).length;
  const opened = () => app.evaluate(() => globalThis.__opened);

  // 1. Renderer isolado: sem Node, sem require, sem process.
  assert.deepEqual(await page.evaluate(() => [typeof window.require, typeof window.process, typeof window.module]), ["undefined", "undefined", "undefined"]);
  pass("renderer sem Node (sandbox + contextIsolation)");

  // 2. Navegar para fora pela própria janela é recusado.
  await page.evaluate(() => { window.location.href = "http://evil.example/"; });
  await page.waitForTimeout(800);
  assert.equal(new URL(page.url()).origin, origin);
  assert.equal(await windows(), 1);
  pass("navegação para outro site recusada na janela");

  // 3. Redirecionamento do próprio servidor para fora também é recusado (will-redirect).
  await page.route("**/__redirect-test", (route) => route.fulfill({ status: 302, headers: { location: "https://example.com/" } }));
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- navegação crua de propósito: testa a janela do Electron, não o roteador do Next
  await page.evaluate(() => { window.location.href = "/__redirect-test"; });
  await page.waitForTimeout(1200);
  assert.notEqual(new URL(page.url()).hostname, "example.com");
  await page.unroute("**/__redirect-test");
  await page.goto(`${origin}/dashboard`);
  pass("redirecionamento para fora recusado");

  // 4. window.open: https externo vai para o navegador do sistema; perigosos negados; interno abre janela do app.
  await page.evaluate(() => {
    window.open("https://wa.me/5519999990000", "_blank");
    window.open("file:///C:/Windows/win.ini", "_blank");
    window.open("javascript:alert(1)", "_blank");
    window.open("http://evil.example/", "_blank");
  });
  await page.waitForTimeout(800);
  assert.deepEqual(await opened(), ["https://wa.me/5519999990000"]);
  assert.equal(await windows(), 1);
  const [child] = await Promise.all([app.waitForEvent("window"), page.evaluate(() => window.open("/leads", "_blank"))]);
  await child.waitForLoadState("domcontentloaded");
  assert.equal(new URL(child.url()).origin, origin);
  // A janela nova segue as mesmas regras.
  await child.evaluate(() => window.open("https://example.org/", "_blank"));
  await page.waitForTimeout(500);
  assert.deepEqual(await opened(), ["https://wa.me/5519999990000", "https://example.org/"]);
  await child.close();
  pass("window.open: externo no navegador do sistema, perigosos negados, interno na janela do app (com as mesmas regras)");

  // 5. Permissões: copiar texto, tela cheia e, só na janela principal, notificações (avisos urgentes opcionais).
  const states = await page.evaluate(async () => {
    const q = async (name) => { try { return (await navigator.permissions.query({ name })).state; } catch (e) { return `erro:${e.name}`; } };
    return { geolocation: await q("geolocation"), camera: await q("camera"), microphone: await q("microphone"), clipboardRead: await q("clipboard-read"), notifications: await q("notifications") };
  });
  const { notifications: notificationState, ...denied } = states;
  for (const [name, state] of Object.entries(denied)) assert.ok(state === "denied" || state.startsWith("erro:"), `${name} deveria estar negada (veio ${state})`);
  assert.ok(notificationState === "granted" || notificationState === "prompt", `notificações deveriam estar liberadas na janela principal (veio ${notificationState})`);
  const geo = await page.evaluate(() => new Promise((resolve) => navigator.geolocation.getCurrentPosition(() => resolve("permitido"), (e) => resolve(`negado:${e.code}`), { timeout: 3000 })));
  assert.match(geo, /^negado:/);
  const copied = await page.evaluate(async () => { try { await navigator.clipboard.writeText("teste sellora"); return "ok"; } catch (e) { return `erro:${e.name}`; } });
  assert.equal(copied, "ok");
  pass(`permissões negadas fora da lista (${Object.entries(denied).map(([k, v]) => `${k}=${v}`).join(", ")}; localização ${geo}); copiar texto liberado; notificações na janela principal=${notificationState}`);

  // 6. <webview> nunca é anexado.
  const webview = await page.evaluate(() => { const el = document.createElement("webview"); el.setAttribute("src", "https://example.com"); document.body.appendChild(el); return typeof el.getWebContentsId; });
  assert.equal(webview, "undefined");
  pass("<webview> desativado");
} catch (error) {
  failed = true;
  console.error(`FAIL ${error.message}`);
} finally {
  await app.close().catch(() => undefined);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => undefined);
}
process.exit(failed ? 1 : 0);
