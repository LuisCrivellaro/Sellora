import { app, BrowserWindow, dialog, safeStorage, session, shell, utilityProcess } from "electron";
import path from "node:path";
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { navigationKind, openUserConfig, permissionAllowed, sealUserConfig, USER_CONFIG_TEMPLATE } from "./policy.mjs";

/**
 * Lê <userData>/sellora.env (cria o modelo na primeira vez). Variáveis já definidas no ambiente têm prioridade.
 * Tokens em texto puro são cifrados no próprio arquivo com safeStorage (DPAPI/Keychain) antes de serem usados.
 */
function loadUserConfig() {
  const file = path.join(app.getPath("userData"), "sellora.env");
  try {
    if (!existsSync(file)) writeFileSync(file, USER_CONFIG_TEMPLATE, { encoding: "utf8", flag: "wx" });
    let text = readFileSync(file, "utf8");
    const canSeal = safeStorage.isEncryptionAvailable();
    if (canSeal) {
      const result = sealUserConfig(text, (plain) => safeStorage.encryptString(plain));
      if (result.sealed.length) {
        const temp = `${file}.tmp`;
        writeFileSync(temp, result.text, { encoding: "utf8", mode: 0o600 });
        renameSync(temp, file);
        text = result.text;
        console.info(`[sellora-desktop] tokens cifrados no arquivo local: ${result.sealed.join(", ")}`);
      }
    } else {
      console.warn("[sellora-desktop] cifra do sistema indisponível: tokens do sellora.env continuam em texto puro.");
    }
    const { values, unreadable } = openUserConfig(text, canSeal ? (data) => safeStorage.decryptString(data) : undefined);
    if (unreadable.length) console.warn(`[sellora-desktop] não foi possível decifrar ${unreadable.join(", ")} (arquivo de outro usuário ou computador?). Cole o valor de novo no sellora.env.`);
    for (const [key, value] of Object.entries(values)) if (!process.env[key]) process.env[key] = value;
    return Object.keys(values);
  } catch (error) { console.warn(`[sellora-desktop] configuração local não lida: ${error.message}`); return []; }
}

let server;
const version = JSON.parse(readFileSync(new URL("../version.json", import.meta.url), "utf8"));
const appLabel = `Sellora ${version.major}.${version.minor}`;
let office; // Escritório 3D (Claw3D + Sellora Gateway Adapter), opcional.
let origin;
let quitting = false;
/**
 * Roda um script Node como utilityProcess do Electron (como o servidor do Sellora), sem ELECTRON_RUN_AS_NODE:
 * o fusível runAsNode fica desligado no executável. Adapta o processo ao formato que o launcher do Claw3D usa.
 */
function forkNode(script, { cwd, env, name }) {
  const child = utilityProcess.fork(script, [], { cwd, env, stdio: "pipe", serviceName: `Sellora ${name}` });
  child.exitCode = null;
  child.once("exit", (code) => { child.exitCode = code; });
  return child;
}
/** Janela do app. As regras de navegação, novas janelas e permissões valem para todas (web-contents-created e sessão). */
function windowFor(url) {
  const win = new BrowserWindow({ title: appLabel, width: 1440, height: 960, minWidth: 800, minHeight: 600, backgroundColor: "#111111", autoHideMenuBar: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false, spellcheck: false } });
  void win.loadURL(url);
  return win;
}
const port = 3187; // Origem estável: localStorage não muda a cada execução.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  /**
   * Regras de navegação para TODO webContents (janelas, iframes e qualquer um criado depois), não só para a
   * primeira janela: sair da origem local é recusado (inclusive por redirecionamento), links https abrem no
   * navegador do sistema, novas janelas internas usam a mesma política e <webview> nunca é anexado.
   */
  app.on("web-contents-created", (_event, contents) => {
    if (contents.getType() === "devtools") return;
    const guard = (event, destination) => { if (origin && navigationKind(destination, origin) !== "internal") event.preventDefault(); };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", guard);
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url: destination }) => {
      const kind = origin ? navigationKind(destination, origin) : "deny";
      if (kind === "internal") windowFor(destination);
      else if (kind === "external") void shell.openExternal(destination);
      return { action: "deny" };
    });
  });
  app.on("second-instance", () => { const win = BrowserWindow.getAllWindows()[0]; if (win) { win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    // Permissões: só as da lista (copiar texto, tela cheia) e só para páginas locais; notificações só da janela principal; dispositivos (USB, HID, serial) nunca.
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => callback(permissionAllowed(permission, details?.requestingUrl || wc?.getURL() || "", origin)));
    session.defaultSession.setPermissionCheckHandler((wc, permission, requestingOrigin) => permissionAllowed(permission, requestingOrigin || wc?.getURL() || "", origin));
    session.defaultSession.setDevicePermissionHandler(() => false);
    console.info("[sellora-desktop] iniciando servidor local");
    // Só os nomes das chaves vão ao log, nunca os valores.
    console.info(`[sellora-desktop] configuração local: ${loadUserConfig().join(", ") || "nenhuma chave preenchida"}`);
    try {
      origin = `http://127.0.0.1:${port}`;
      // Nunca se conectar silenciosamente a um serviço que já ocupava a porta.
      const { createServer } = await import("node:net");
      await new Promise((resolve, reject) => { const check = createServer(); check.once("error", reject); check.listen(port, "127.0.0.1", () => check.close(resolve)); });
      const root = app.isPackaged ? path.join(process.resourcesPath, "web") : path.resolve(".desktop-web");
      server = utilityProcess.fork(path.join(root, "server.js"), [], { cwd: root, env: { ...process.env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port), PROSPECCAO_EXECUTOR: "osm", SELLORA_DATA_DIR: path.join(app.getPath("userData"), "demo-generator"), SELLORA_BACKUP_DIR: path.join(app.getPath("userData"), "backups") }, stdio: "pipe" });
      const log = (data) => appendFileSync(path.join(app.getPath("userData"), "startup.log"), data.toString());
      server.stderr?.on("data", log);
      server.stdout?.on("data", log);
      server.on("exit", () => { if (!quitting) { dialog.showErrorBox("Sellora", "O servidor local encerrou. Feche e abra o aplicativo novamente."); app.quit(); } });
      let ready = false;
      for (let i = 0; i < 100; i++) {
        try { const r = await fetch(`${origin}/api/prospeccao/status`, { signal: AbortSignal.timeout(800) }); if (r.ok) { ready = true; break; } } catch { /* starting */ }
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      if (!ready) throw new Error("Não foi possível iniciar o servidor local.");
      windowFor(`${origin}/leads?aba=demos`);
      void startOffice(root, log);
    } catch (error) { dialog.showErrorBox("Não foi possível abrir o Sellora", error.code === "EADDRINUSE" ? `A porta ${port} está ocupada. Feche outra instância do Sellora ou o serviço nessa porta.` : error.message); app.quit(); }
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => { quitting = true; office?.stop(); server?.kill(); });

  /**
   * Cloud 3D: sobe o Claw3D local (só 127.0.0.1, token por sessão, somente leitura) se ele estiver preparado
   * em SELLORA_CLAW3D_DIR ou em <userData>/claw3d/app (node integrations/claw3d/setup.mjs --dir ...).
   * Sem Claw3D preparado, a aba mostra o estado real e o restante do app segue normal.
   */
  async function startOffice(root, log) {
    try {
      const appDir = process.env.SELLORA_CLAW3D_DIR || (app.isPackaged ? path.join(app.getPath("userData"), "claw3d", "app") : path.join(app.getPath("home"), ".sellora", "claw3d", "app"));
      if (!existsSync(path.join(appDir, ".next", "BUILD_ID"))) { log(`[cloud-3d] Claw3D não preparado em ${appDir}; aba Cloud 3D sem escritório.
`); return; }
      const { startClaw3d } = await import(pathToFileURL(path.join(root, "integrations", "claw3d", "launcher.mjs")).href);
      office = startClaw3d({ appDir, stateDir: path.join(app.getPath("userData"), "claw3d", "state"), bridgeUrl: origin, fork: forkNode, log: (line) => log(`${line}
`) });
      office.done.then((code) => { if (!quitting) log(`[cloud-3d] escritório encerrou (código ${code}); o restante do app continua.
`); });
    } catch (error) { log(`[cloud-3d] não iniciou: ${error.message}
`); }
  }
}
