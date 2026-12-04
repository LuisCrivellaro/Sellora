/**
 * Verificação do instalador (release/Sellora-<versão>-Windows-x64-Instalador.exe) sem tocar na instalação real:
 *
 * 1. Instala em silêncio (/S) numa pasta temporária (/D=...), só para este usuário, sem pedir administrador.
 * 2. Confere Sellora.exe, desinstalador, entrada em "Aplicativos instalados" (HKCU) e atalhos "Sellora".
 * 3. Abre o app instalado num perfil temporário, mede o tempo até o servidor responder e confere a versão no título.
 * 4. Desinstala em silêncio: arquivos, atalhos e entrada somem; os dados do usuário (%APPDATA%\sellora) ficam intactos.
 *
 * Não roda se o Sellora já estiver instalado ou se já houver um atalho "Sellora.lnk" (para não mexer neles).
 * Uso: node desktop/verify-installer.mjs   (depois de `npm run desktop:build`)
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { displayVersion } from "../src/lib/release-version.ts";

const root = path.resolve(import.meta.dirname, "..");
const version = JSON.parse(await readFile(path.join(root, "version.json"), "utf8"));
const shown = displayVersion(version);
const installer = path.join(root, "release", `Sellora-${shown}-Windows-x64-Instalador.exe`);
assert.ok(existsSync(installer), `Instalador não encontrado: ${installer}. Rode npm run desktop:build.`);

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const literal = (value) => `'${value.replaceAll("'", "''")}'`;
const powershell = (command) => {
  const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", command], { env, windowsHide: true, encoding: "utf8" });
  return { ...result, stdout: (result.stdout ?? "").trim() };
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pass = (message) => console.log(`PASS ${message}`);

const uninstallEntries = `@(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Sellora*' })`;
const folders = JSON.parse(powershell(`[pscustomobject]@{ desktop = [Environment]::GetFolderPath('Desktop'); programs = [Environment]::GetFolderPath('Programs'); appData = $env:APPDATA } | ConvertTo-Json -Compress`).stdout);
const shortcuts = [path.join(folders.desktop, "Sellora.lnk"), path.join(folders.programs, "Sellora.lnk")];

assert.equal(powershell(`${uninstallEntries}.Count`).stdout, "0", "O Sellora já está instalado neste usuário: a verificação não mexe numa instalação real.");
for (const file of shortcuts) assert.ok(!existsSync(file), `Já existe ${file}: a verificação não sobrescreve atalhos.`);

// Dados reais do usuário: a desinstalação não pode tocar neles.
const userData = path.join(folders.appData, "sellora");
const fingerprint = (file) => (existsSync(file) ? `${statSync(file).size}:${statSync(file).mtimeMs}` : "ausente");
const watched = ["sellora.env", path.join("demo-generator", "security", "app-lock.json")].map((name) => path.join(userData, name));
const before = watched.map(fingerprint);

const work = await mkdtemp(path.join(tmpdir(), "sellora-installer-qa-"));
const installDir = path.join(work, "app");
const profile = path.join(work, "perfil");
const appExe = path.join(installDir, "Sellora.exe");
const ownProcesses = `Get-CimInstance Win32_Process -Filter "Name='Sellora.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith(${literal(installDir)}, [StringComparison]::OrdinalIgnoreCase) }`;
let failed = false;
let installed = false;

try {
  // 1. Instalação silenciosa. /D= precisa ser o último argumento e vai sem aspas (regra do NSIS).
  assert.ok(!installDir.includes(" "), "A pasta temporária não pode ter espaços (limitação do /D= do NSIS)");
  const installStarted = Date.now();
  const install = powershell(`$p = Start-Process -FilePath ${literal(installer)} -ArgumentList '/S /D=${installDir}' -Wait -PassThru; exit $p.ExitCode`);
  installed = true;
  assert.equal(install.status, 0, `O instalador terminou com código ${install.status}: ${install.stderr}`);
  console.log(`INFO instalação silenciosa em ${Math.round((Date.now() - installStarted) / 1000)} s`);

  // 2. Arquivos, desinstalador, entrada no Windows e atalhos.
  assert.ok(existsSync(appExe), `Sellora.exe não foi instalado em ${installDir}`);
  const uninstaller = path.join(installDir, "Uninstall Sellora.exe");
  assert.ok(existsSync(uninstaller), "Desinstalador ausente");
  assert.ok(existsSync(path.join(installDir, "resources", "app.asar")), "app.asar ausente");
  assert.ok(existsSync(path.join(installDir, "resources", "web", "server.js")), "servidor local (resources/web) ausente");
  const entry = JSON.parse(powershell(`${uninstallEntries} | Select-Object DisplayName, DisplayVersion, QuietUninstallString | ConvertTo-Json -Compress`).stdout || "null");
  assert.ok(entry && !Array.isArray(entry), "Deveria haver exatamente uma entrada do Sellora em Aplicativos instalados");
  // O NSIS do electron-builder guarda a pasta em outra chave; a desinstalação silenciosa aponta para o desinstalador instalado.
  assert.ok(String(entry.QuietUninstallString).toLowerCase().includes(uninstaller.toLowerCase()) && String(entry.QuietUninstallString).endsWith(" /S"), `QuietUninstallString inesperado: ${entry.QuietUninstallString}`);
  assert.match(String(entry.DisplayVersion), new RegExp(`^${shown.replace(".", "\\.")}(\\.0)?$`));
  for (const file of shortcuts) assert.ok(existsSync(file), `Atalho ausente: ${file}`);
  const target = powershell(`(New-Object -ComObject WScript.Shell).CreateShortcut(${literal(shortcuts[0])}).TargetPath`).stdout;
  assert.equal(path.resolve(target), path.resolve(appExe), "O atalho da Área de Trabalho deve abrir o app instalado");
  pass(`instalador por usuário, sem administrador: arquivos, desinstalador, entrada ${entry.DisplayVersion} e atalhos da Área de Trabalho e do Menu Iniciar`);

  // 3. Abertura do app instalado num perfil temporário.
  const launchedAt = Date.now();
  const launched = powershell(`Start-Process -FilePath ${literal(appExe)} -ArgumentList ${literal(`--user-data-dir="${profile}"`)}`);
  assert.equal(launched.status, 0, launched.stderr);
  let ready = false;
  for (const until = launchedAt + 300_000; !ready && Date.now() < until;) {
    ready = (await readFile(path.join(profile, "startup.log"), "utf8").catch(() => "")).includes("Ready");
    if (!ready) await sleep(250);
  }
  assert.ok(ready, "O app instalado não iniciou o servidor local");
  const seconds = ((Date.now() - launchedAt) / 1000).toFixed(1);
  let title = "";
  for (const until = Date.now() + 30_000; !title.includes(`Sellora ${shown}`) && Date.now() < until;) {
    title = powershell(`${ownProcesses} | ForEach-Object { (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).MainWindowTitle }`).stdout;
    if (!title.includes(`Sellora ${shown}`)) await sleep(500);
  }
  assert.ok(title.includes(`Sellora ${shown}`), `A janela deveria exibir Sellora ${shown}`);
  console.log(`INFO app instalado pronto em ${seconds} s (o portátil levava de 28 s a 122 s)`);
  pass(`app instalado abre, sobe o servidor local e mostra Sellora ${shown} no título`);
  powershell(`${ownProcesses} | ForEach-Object { $window = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($window -and $window.MainWindowHandle -ne 0) { $null = $window.CloseMainWindow() } }`);
  for (let i = 0; i < 40 && powershell(`@(${ownProcesses}).Count`).stdout !== "0"; i++) await sleep(500);
  assert.equal(powershell(`@(${ownProcesses}).Count`).stdout, "0", "O app instalado não fechou");

  // 4. Desinstalação silenciosa. O desinstalador do NSIS se copia para o %TEMP% e volta logo: espera os arquivos sumirem.
  const uninstall = powershell(`$p = Start-Process -FilePath ${literal(uninstaller)} -ArgumentList '/S' -Wait -PassThru; exit $p.ExitCode`);
  assert.equal(uninstall.status, 0, `O desinstalador terminou com código ${uninstall.status}: ${uninstall.stderr}`);
  for (let i = 0; i < 120 && (existsSync(appExe) || powershell(`${uninstallEntries}.Count`).stdout !== "0"); i++) await sleep(500);
  installed = existsSync(appExe);
  assert.ok(!existsSync(appExe), "Sellora.exe continuou instalado depois da desinstalação");
  assert.equal(powershell(`${uninstallEntries}.Count`).stdout, "0", "A entrada em Aplicativos instalados continuou");
  for (const file of shortcuts) assert.ok(!existsSync(file), `Atalho continuou depois da desinstalação: ${file}`);
  assert.deepEqual(watched.map(fingerprint), before, "A desinstalação mexeu nos dados do usuário em %APPDATA%\\sellora");
  assert.ok(existsSync(path.join(profile, "startup.log")), "A desinstalação apagou o perfil usado pelo app");
  pass("desinstalação silenciosa remove arquivos, atalhos e a entrada; perfil e dados do usuário ficam intactos");
} catch (error) {
  failed = true;
  console.error(`FAIL ${error.message}`);
} finally {
  powershell(`${ownProcesses} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`);
  const leftover = path.join(installDir, "Uninstall Sellora.exe");
  if (installed && existsSync(leftover)) {
    // Falhou no meio: desfaz a instalação de teste para não deixar entrada nem atalhos para trás.
    powershell(`Start-Process -FilePath ${literal(leftover)} -ArgumentList '/S' -Wait`);
    for (let i = 0; i < 60 && existsSync(appExe); i++) await sleep(500);
  }
  await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => undefined);
}
process.exit(failed ? 1 : 0);
