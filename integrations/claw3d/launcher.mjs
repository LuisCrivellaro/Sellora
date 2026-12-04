// Sobe o escritório 3D local da Sellora: Sellora Gateway Adapter + servidor do Claw3D.
//
// Usado pelo Electron (desktop/main.mjs) e, no desenvolvimento, por `node integrations/claw3d/launcher.mjs`.
// - Gera um token aleatório por sessão para o adaptador; ele fica só no settings.json privado do
//   Claw3D (lido pelo proxy do servidor), nunca no navegador.
// - Claw3D e adaptador escutam só em 127.0.0.1.
// - Encerrar o launcher encerra os dois processos.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";


export const CLAW3D_DEFAULTS = { port: 3190, adapterPort: 18790 };
/** Andar do Claw3D ligado ao adaptador da Sellora (perfil "hermes"). */
export const SELLORA_FLOOR_ID = "hermes-first";
const CRLF = String.fromCharCode(13, 10);
/** Origens locais da Sellora que podem enquadrar o escritório (dev 3100, produção local 3102, desktop 3187). */
export const SELLORA_FRAME_ANCESTORS = ["http://localhost:3100", "http://127.0.0.1:3100", "http://localhost:3102", "http://127.0.0.1:3102", "http://localhost:3187", "http://127.0.0.1:3187"];

/** Ajusta os cabeçalhos do Claw3D para que só as origens locais da Sellora possam enquadrá-lo. */
export function frameHeaders(headers, ancestors = SELLORA_FRAME_ANCESTORS) {
  const next = { ...headers };
  delete next["x-frame-options"];
  const csp = next["content-security-policy"];
  if (typeof csp === "string") {
    next["content-security-policy"] = csp
      .replace(/frame-ancestors [^;]*/i, `frame-ancestors 'self' ${ancestors.join(" ")}`)
      // A página é servida em http local; não força https nos recursos.
      .replace(/;\s*upgrade-insecure-requests/i, "");
  }
  return next;
}

/**
 * Proxy local fino na frente do Claw3D (que fixa frame-ancestors 'self' no build): repassa HTTP e
 * WebSocket sem alterar conteúdo, só os cabeçalhos de enquadramento. Escuta apenas em 127.0.0.1.
 */
export function startFrameProxy({ port, targetPort, ancestors = SELLORA_FRAME_ANCESTORS, log = console.log, onOfficeEntry = () => {} }) {
  const server = http.createServer((req, res) => {
    // Entrada usada pela Sellora: o gateway já vem configurado pelo launcher, então o assistente de
    // primeira conexão do Claw3D (salvo no localStorage desta origem) é marcado como concluído.
    if (req.url === "/__sellora/office") {
      // Volta o escritório para o andar da Sellora antes de carregar (o Claw3D pode ter trocado de andar).
      try { onOfficeEntry(); } catch (error) { log(`[frame-proxy] não foi possível fixar o andar: ${error.message}`); }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": `default-src 'none'; script-src 'unsafe-inline'; frame-ancestors 'self' ${ancestors.join(" ")}` });
      res.end(`<!doctype html><meta charset="utf-8"><title>Cloud 3D</title><script>try{localStorage.setItem("claw3d:onboarding:completed","true")}catch(e){}location.replace("/office")</script>`);
      return;
    }
    const upstream = http.request({ host: "127.0.0.1", port: targetPort, method: req.method, path: req.url, headers: req.headers }, (response) => {
      res.writeHead(response.statusCode ?? 502, frameHeaders(response.headers, ancestors));
      response.pipe(res);
    });
    upstream.on("error", () => { if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" }); res.end("Escritório 3D iniciando ou indisponível."); });
    req.pipe(upstream);
  });
  server.on("upgrade", (req, socket, head) => {
    const upstream = net.connect(targetPort, "127.0.0.1", () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`, ...Object.entries(req.headers).flatMap(([key, value]) => (Array.isArray(value) ? value : [value]).map((item) => `${key}: ${item}`))];
      upstream.write(`${lines.join(CRLF)}${CRLF}${CRLF}`);
      if (head?.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    const close = () => { upstream.destroy(); socket.destroy(); };
    upstream.on("error", close);
    socket.on("error", close);
  });
  server.on("error", (error) => log(`[frame-proxy] ${error.message}`));
  server.listen(port, "127.0.0.1");
  return server;
}

/**
 * Fixa o Claw3D no andar da Sellora: gateway apontando para o adaptador local, com o token da sessão,
 * e andar ativo da Sellora. Preserva o resto do settings.json (avatares, mesas, preferências).
 * Motivo: depois de uma falha de conexão o Claw3D pode trocar sozinho para o andar "OpenClaw", que pede um
 * servidor que a Sellora não usa, e passa a gravar essa escolha (perdendo o token do perfil "demo").
 */
export function writeStudioSettings(stateDir, { adapterPort, token }) {
  const dir = path.join(stateDir, "claw3d");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "settings.json");
  let current = {};
  try { const parsed = JSON.parse(readFileSync(file, "utf8")); if (parsed && typeof parsed === "object") current = parsed; } catch { /* primeiro uso ou arquivo inválido */ }
  const url = `ws://localhost:${adapterPort}`;
  const previous = current.gateway && typeof current.gateway === "object" ? current.gateway : {};
  // Perfil "hermes": habilita skills (Kanban) no Claw3D e conecta com o token da sessão injetado pelo proxy do
  // servidor. (No perfil "openclaw" o navegador manda assinatura de dispositivo no lugar do token e o adaptador
  // recusa; no "demo" não há skills.) O adaptador se anuncia como "hermes" no handshake, então perfil
  // selecionado, handshake e andar coincidem e o Claw3D não troca de andar sozinho. Todos os perfis conhecidos
  // apontam para o adaptador: nenhum andar leva a um servidor externo.
  const gateway = {
    ...previous, url, token, adapterType: "hermes",
    profiles: { ...(previous.profiles ?? {}), hermes: { url, token }, openclaw: { url, token }, demo: { url, token } },
    lastKnownGood: { adapterType: "hermes", url, token },
  };
  const floors = current.officeFloors && typeof current.officeFloors === "object" ? { ...current.officeFloors } : undefined;
  for (const [id, provider] of [["lobby", "demo"], ["openclaw-ground", "openclaw"], ["hermes-first", "hermes"]]) {
    if (floors?.[id]) floors[id] = { ...floors[id], provider, gatewayUrl: url, status: "disconnected", lastErrorCode: null, lastErrorMessage: null };
  }
  const next = { ...current, version: 1, gateway, activeFloorId: SELLORA_FLOOR_ID, ...(floors ? { officeFloors: floors } : {}) };
  writeFileSync(file, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 });
}

/** Arquivos do adaptador copiados para server/ do Claw3D (o checkout do Claw3D em si não é alterado). */
export const ADAPTER_FILES = ["sellora-gateway-adapter.cjs", "sellora-gateway-core.cjs", "sellora-agent-profiles.cjs"];

/**
 * Copia o adaptador e os perfis padrão dos agentes (integrations/claw3d/agent-profiles → server/sellora-agent-profiles).
 * A pasta de perfis é recriada a cada cópia para não sobrar arquivo removido do repositório. Edições feitas no
 * Agent Editor não ficam aqui: ficam no estado privado do Claw3D.
 */
export function installAdapterFiles(sourceDir, appDir) {
  for (const file of ADAPTER_FILES) {
    const source = path.join(sourceDir, file);
    if (existsSync(source)) copyFileSync(source, path.join(appDir, "server", file));
  }
  const profiles = path.join(sourceDir, "agent-profiles");
  if (existsSync(profiles)) {
    const target = path.join(appDir, "server", "sellora-agent-profiles");
    rmSync(target, { recursive: true, force: true });
    cpSync(profiles, target, { recursive: true });
  }
}

const SECRET_ENV = /(_TOKEN|_SECRET|_PASSWORD|_API_KEY|_ANON_KEY|_SERVICE_ROLE_KEY|_PUBLISHABLE_KEY)$/i;

/** Ambiente dos processos do Claw3D: sem chaves de IA nem do Supabase; ELECTRON_RUN_AS_NODE só quando o executável roda como Node. */
export function claw3dEnv(base, env = {}, { runAsNode }) {
  const result = { ...base, ...env };
  if (runAsNode) result.ELECTRON_RUN_AS_NODE = "1";
  else delete result.ELECTRON_RUN_AS_NODE;
  // O Claw3D é código de terceiros: nenhum segredo do Sellora (tokens do sellora.env, chaves de IA, Supabase) chega a ele.
  for (const key of Object.keys(result)) if (SECRET_ENV.test(key)) delete result[key];
  return result;
}

/**
 * Inicia os dois processos. Retorna { url, stop, done }.
 * appDir: checkout do Claw3D preparado por setup.mjs; stateDir: pasta privada de estado.
 * fork (opcional): inicia um script Node sem ELECTRON_RUN_AS_NODE. O app desktop passa o utilityProcess do
 * Electron, o que permite desligar o fusível runAsNode do executável. Sem fork, roda `nodePath script` (linha de comando, testes).
 */
export function startClaw3d({ appDir, stateDir, bridgeUrl, port = CLAW3D_DEFAULTS.port, adapterPort = CLAW3D_DEFAULTS.adapterPort, nodePath = process.execPath, env = {}, log = console.log, fork }) {
  if (!existsSync(path.join(appDir, ".next", "BUILD_ID"))) throw new Error(`Claw3D não preparado em ${appDir}. Rode: node integrations/claw3d/setup.mjs`);
  // O adaptador roda de dentro do checkout do Claw3D (usa o `ws` de lá): copia a versão que acompanha esta
  // Sellora a cada início, para uma atualização do app não ficar com o adaptador antigo.
  const here = path.dirname(fileURLToPath(import.meta.url));
  installAdapterFiles(here, appDir);
  if (!existsSync(path.join(appDir, "server", "sellora-gateway-adapter.cjs"))) throw new Error("Adaptador Sellora ausente no Claw3D. Rode o setup novamente.");
  const token = randomBytes(24).toString("base64url");
  writeStudioSettings(stateDir, { adapterPort, token });
  const baseEnv = claw3dEnv(process.env, env, { runAsNode: !fork });
  const children = [];
  const launch = (name, args, extraEnv) => {
    const options = { cwd: appDir, env: { ...baseEnv, ...extraEnv } };
    const child = fork
      ? fork(path.join(appDir, args[0]), { ...options, name })
      : spawn(nodePath, args, { ...options, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child.stdout?.on("data", (chunk) => log(`[${name}] ${String(chunk).trimEnd()}`));
    child.stderr?.on("data", (chunk) => log(`[${name}] ${String(chunk).trimEnd()}`));
    children.push(child);
    return child;
  };
  const adapter = launch("sellora-gateway", ["server/sellora-gateway-adapter.cjs"], {
    SELLORA_ADAPTER_PORT: String(adapterPort), SELLORA_ADAPTER_TOKEN: token, SELLORA_BRIDGE_URL: bridgeUrl, OPENCLAW_STATE_DIR: stateDir,
  });
  // O Claw3D roda numa porta interna; a porta pública (local) é a do proxy de enquadramento.
  const studio = launch("claw3d", ["server/index.js"], {
    NODE_ENV: "production", PORT: String(port + 1), HOST: "127.0.0.1", OPENCLAW_STATE_DIR: stateDir,
    // O proxy só aceita o adaptador local configurado acima.
    UPSTREAM_ALLOWLIST: "127.0.0.1,localhost",
    NEXT_TELEMETRY_DISABLED: "1",
  });
  const proxy = startFrameProxy({ port, targetPort: port + 1, log, onOfficeEntry: () => writeStudioSettings(stateDir, { adapterPort, token }) });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    proxy.close();
    for (const child of children) if (child.exitCode === null) child.kill();
  };
  const done = Promise.race([adapter, studio].map((child) => new Promise((resolve) => child.once("exit", (code) => resolve(code)))));
  done.then(stop);
  return { url: `http://127.0.0.1:${port}/__sellora/office`, stop, done, pids: children.map((child) => child.pid) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const service = startClaw3d({
    // Fora do repositório (ver setup.mjs): estado gravado dentro do projeto faz o Next recarregar a página em loop.
    appDir: process.env.SELLORA_CLAW3D_DIR || path.join(os.homedir(), ".sellora", "claw3d", "app"),
    stateDir: process.env.SELLORA_CLAW3D_STATE || path.join(os.homedir(), ".sellora", "claw3d", "state"),
    bridgeUrl: process.env.SELLORA_BRIDGE_URL || "http://127.0.0.1:3100",
    port: Number(process.env.SELLORA_CLAW3D_PORT || CLAW3D_DEFAULTS.port),
  });
  console.log(`Cloud 3D: ${service.url}`);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { service.stop(); process.exit(0); });
  service.done.then((code) => process.exit(code ?? 0));
}
