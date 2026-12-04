/**
 * Verificação do app empacotado (portátil em release/, depois de `npm run desktop:build`) num perfil temporário:
 *
 * 1. Tokens do <userData>/sellora.env são cifrados no próprio arquivo (safeStorage: DPAPI no Windows) e o resto fica legível.
 * 2. A chave da nuvem cifrada chega ao servidor local: /api/demos/providers diz keyConfigured sem devolver a chave.
 *    Só valores FALSOS: nenhuma chamada à Anthropic é feita (a rota só confere se a chave existe).
 * 3. Bloqueio do app: liga com PIN, janela nova começa bloqueada sem ler o CRM, PIN errado recusado, desbloqueia, desliga.
 *
 * Uso: node desktop/verify-config.mjs   (feche o Sellora antes: a porta 3187 precisa estar livre)
 */
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { displayVersion } from "../src/lib/release-version.ts";

const root = path.resolve(import.meta.dirname, "..");
const ORIGIN = "http://127.0.0.1:3187";
const version = JSON.parse(await readFile(path.join(root, "version.json"), "utf8"));
const executable = path.join(root, `release/Sellora-${displayVersion(version)}-Windows-x64.exe`);
assert.ok(existsSync(executable), `Portátil não encontrado: ${executable}. Rode npm run desktop:build.`);

const FAKE = { COOLIFY_API_TOKEN: "fake-coolify-token-qa-0000000000", SELLORA_ANTHROPIC_API_KEY: "sk-ant-FAKE-qa-000000000000000000000000" };
const profile = await mkdtemp(path.join(tmpdir(), "sellora-config-qa-"));
const configFile = path.join(profile, "sellora.env");
await writeFile(configFile, `# perfil de teste\nCOOLIFY_API_TOKEN=${FAKE.COOLIFY_API_TOKEN}\nSELLORA_ANTHROPIC_API_KEY=${FAKE.SELLORA_ANTHROPIC_API_KEY}\nSELLORA_DEMO_MAX_IMAGES=2\n`);

// Nada do ambiente desta máquina deve mascarar o que vem do sellora.env.
const env = { ...process.env, SELLORA_DATA_DIR: path.join(profile, "demo-generator"), SELLORA_CLAW3D_DIR: path.join(profile, "sem-claw3d") };
for (const key of ["ELECTRON_RUN_AS_NODE", ...Object.keys(FAKE)]) delete env[key];
const literal = (value) => `'${value.replaceAll("'", "''")}'`;
const powershell = (command) => spawnSync("powershell.exe", ["-NoProfile", "-Command", command], { env, windowsHide: true, encoding: "utf8" });
const processes = `Get-CimInstance Win32_Process -Filter "Name='Sellora.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains(${literal(profile)}) }`;

const launched = powershell(`Start-Process -FilePath ${literal(executable)} -ArgumentList ${literal(`--user-data-dir="${profile}"`)}`);
assert.equal(launched.status, 0, launched.stderr);
let browser;
let failed = false;
const pass = (message) => console.log(`PASS ${message}`);
try {
  let ready = false;
  // Mesma folga do verify.mjs: o portátil se descompacta a cada abertura (28–122 s medidos).
  const started = Date.now();
  for (const until = started + 300_000; !ready && Date.now() < until;) {
    ready = (await readFile(path.join(profile, "startup.log"), "utf8").catch(() => "")).includes("Ready");
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(ready, "O portátil não iniciou o servidor no perfil isolado");
  console.log(`INFO portátil pronto em ${Math.round((Date.now() - started) / 1000)} s`);

  // 1. Cifra no arquivo.
  const sealed = await readFile(configFile, "utf8");
  for (const [key, value] of Object.entries(FAKE)) {
    assert.match(sealed, new RegExp(`^${key}=enc:v1:[A-Za-z0-9+/=]+$`, "m"), `${key} deveria estar cifrado`);
    assert.ok(!sealed.includes(value), `${key} ainda aparece em texto puro`);
  }
  assert.match(sealed, /^SELLORA_DEMO_MAX_IMAGES=2$/m);
  assert.match(sealed, /^# perfil de teste$/m);
  pass("tokens do sellora.env cifrados no arquivo (enc:v1:, DPAPI); comentários e valores comuns preservados");

  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/configuracoes`);
  await expect(page.getByRole("heading", { level: 1, name: "Configurações" })).toBeVisible({ timeout: 60_000 });

  // 2. A chave cifrada chega ao servidor, que só informa que ela existe.
  const providers = await page.evaluate(async () => {
    const res = await fetch("/api/demos/providers", { cache: "no-store" });
    return { status: res.status, text: await res.text() };
  });
  assert.equal(providers.status, 200, providers.text);
  assert.equal(JSON.parse(providers.text).cloud.keyConfigured, true);
  assert.ok(!providers.text.includes(FAKE.SELLORA_ANTHROPIC_API_KEY) && !providers.text.includes("sk-ant-"), "a rota não pode devolver a chave");
  pass("chave da nuvem decifrada chega ao servidor: keyConfigured=true, sem a chave na resposta (nenhuma chamada paga)");

  // 3. Bloqueio do app.
  const api = (method, body) => page.evaluate(async ({ method, body }) => {
    const res = await fetch("/api/lock", { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  }, { method, body });
  assert.equal((await api("GET")).data.enabled, false);
  const configured = await api("PUT", { pin: "2468", idleMinutes: 5 });
  assert.equal(configured.status, 200, JSON.stringify(configured.data));
  assert.ok(existsSync(path.join(profile, "demo-generator", "security", "app-lock.json")), "arquivo do bloqueio fora do perfil do app");
  const lockText = await readFile(path.join(profile, "demo-generator", "security", "app-lock.json"), "utf8");
  assert.ok(!lockText.includes("2468"), "o PIN não pode ficar no arquivo");

  const reopened = await browser.newContext();
  const other = await reopened.newPage();
  await other.goto(`${ORIGIN}/leads`);
  const lockScreen = other.getByRole("heading", { level: 1, name: "Digite o PIN para continuar" });
  await expect(lockScreen).toBeVisible({ timeout: 60_000 });
  assert.equal(await other.evaluate(() => window.localStorage.getItem("sellora.db.v1")), null);
  await other.getByLabel("PIN").fill("0000");
  await other.getByRole("button", { name: "Desbloquear" }).click();
  await expect(other.getByText("PIN incorreto.")).toBeVisible();
  await other.getByLabel("PIN").fill("2468");
  await other.getByRole("button", { name: "Desbloquear" }).click();
  await expect(other.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible({ timeout: 60_000 });
  await reopened.close();

  const disabled = await api("DELETE", { currentPin: "2468" });
  assert.equal(disabled.status, 200, JSON.stringify(disabled.data));
  assert.equal(disabled.data.enabled, false);
  pass("bloqueio no app empacotado: liga, janela nova começa bloqueada sem ler o CRM, PIN errado recusado, desbloqueia e desliga");
} catch (error) {
  failed = true;
  console.error(`FAIL ${error.message}`);
} finally {
  if (browser) await browser.close().catch(() => undefined);
  powershell(`${processes} | ForEach-Object { $window = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($window -and $window.MainWindowHandle -ne 0) { $null = $window.CloseMainWindow() } }`);
  for (let i = 0; i < 20 && powershell(`(${processes} | Measure-Object).Count`).stdout.trim() !== "0"; i++) await new Promise((resolve) => setTimeout(resolve, 500));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => undefined);
}
process.exit(failed ? 1 : 0);
