// Onde procurar o Claude Code e o Codex neste computador. Módulo JavaScript puro para ser usado
// pelo servidor do app (claude-server.ts, codex-server.ts) e por scripts/doctor.mjs sem duplicar regras.
// Nunca executa nada: só lista caminhos e confere se o arquivo existe.
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

/** @typedef {{ path: string, source: string }} Candidate */

const HOMEBREW_DIRS = ["/opt/homebrew/bin", "/usr/local/bin"];

function context(opts = {}) {
  const platform = opts.platform ?? process.platform;
  return {
    platform,
    env: opts.env ?? process.env,
    home: opts.home ?? homedir(),
    // npm i -g com um Node instalado só no perfil (ex.: ~/.local/node) grava ao lado do executável do Node.
    nodeBin: opts.nodeBin ?? path.dirname(process.execPath),
    pathApi: platform === "win32" ? path.win32 : path.posix,
  };
}

async function listDir(dir) {
  return readdir(dir).catch(() => []);
}

/** Cópias do Claude Code que acompanham o app Claude (<raiz>/<versão>/<build>/…), da mais recente para a mais antiga. */
async function bundledClaude(root, relative, p) {
  const found = [];
  for (const version of await listDir(root)) {
    for (const build of await listDir(p.join(root, version))) {
      const file = p.join(root, version, build, ...relative);
      const info = await stat(file).catch(() => null);
      if (info?.isFile()) found.push({ file, time: info.mtimeMs });
    }
  }
  return found.sort((a, b) => b.time - a.time).map((f) => f.file);
}

/** @returns {Promise<Candidate[]>} */
export async function claudeCandidates(opts) {
  const { platform, env, home, nodeBin, pathApi: p } = context(opts);
  const filename = platform === "win32" ? "claude.exe" : "claude";
  /** @type {Candidate[]} */
  const out = [];
  if (env.SELLORA_CLAUDE_PATH) out.push({ path: env.SELLORA_CLAUDE_PATH, source: "SELLORA_CLAUDE_PATH" });
  for (const dir of (env.PATH ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean)) out.push({ path: p.join(dir, filename), source: "PATH" });
  out.push({ path: p.join(home, ".local", "bin", filename), source: "instalador nativo (~/.local/bin)" });
  if (platform === "win32" && env.APPDATA) {
    for (const file of await bundledClaude(p.join(env.APPDATA, "Claude", "claude-code"), [filename], p)) out.push({ path: file, source: "app Claude" });
  }
  if (platform === "darwin") {
    for (const dir of HOMEBREW_DIRS) out.push({ path: p.join(dir, filename), source: "Homebrew" });
    const root = p.join(home, "Library", "Application Support", "Claude", "claude-code");
    for (const file of await bundledClaude(root, ["claude.app", "Contents", "MacOS", "claude"], p)) out.push({ path: file, source: "app Claude" });
  }
  if (platform !== "win32") out.push({ path: p.join(nodeBin, filename), source: "pasta do Node (npm global)" });
  return out;
}

/** @returns {Promise<Candidate[]>} */
export async function codexCandidates(opts) {
  const { platform, env, home, nodeBin, pathApi: p } = context(opts);
  const filename = platform === "win32" ? "codex.exe" : "codex";
  /** @type {Candidate[]} */
  const out = [];
  if (env.SELLORA_CODEX_PATH) out.push({ path: env.SELLORA_CODEX_PATH, source: "SELLORA_CODEX_PATH" });
  for (const dir of (env.PATH ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean)) out.push({ path: p.join(dir, filename), source: "PATH" });
  if (platform === "win32") {
    for (const editor of [".antigravity-ide", ".vscode", ".cursor"]) {
      const extensions = p.join(home, editor, "extensions");
      for (const entry of await listDir(extensions)) {
        if (entry.startsWith("openai.chatgpt-")) out.push({ path: p.join(extensions, entry, "bin", "windows-x86_64", filename), source: `extensão ChatGPT (${editor})` });
      }
    }
  } else {
    if (platform === "darwin") for (const dir of HOMEBREW_DIRS) out.push({ path: p.join(dir, filename), source: "Homebrew" });
    out.push({ path: p.join(nodeBin, filename), source: "pasta do Node (npm global)" });
  }
  return out;
}

/** Primeiro candidato que existe como arquivo não vazio. @returns {Promise<Candidate | null>} */
export async function firstExisting(candidates) {
  for (const candidate of candidates) {
    const info = await stat(candidate.path).catch(() => null);
    if (info?.isFile() && info.size > 0) return candidate;
  }
  return null;
}

export const findClaude = async (opts) => firstExisting(await claudeCandidates(opts));
export const findCodex = async (opts) => firstExisting(await codexCandidates(opts));

/** Navegadores Chromium usados pela auditoria em navegador real (QA das demos V6). @returns {Candidate[]} */
export function browserCandidates(opts) {
  const { platform, env, pathApi: p } = context(opts);
  /** @type {Candidate[]} */
  const out = [];
  if (env.SELLORA_QA_BROWSER) out.push({ path: env.SELLORA_QA_BROWSER, source: "SELLORA_QA_BROWSER" });
  if (platform === "win32") {
    if (env["ProgramFiles(x86)"]) out.push({ path: p.join(env["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe"), source: "Edge" });
    if (env.ProgramFiles) out.push({ path: p.join(env.ProgramFiles, "Microsoft", "Edge", "Application", "msedge.exe"), source: "Edge" });
    if (env.ProgramFiles) out.push({ path: p.join(env.ProgramFiles, "Google", "Chrome", "Application", "chrome.exe"), source: "Chrome" });
    if (env.LOCALAPPDATA) out.push({ path: p.join(env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"), source: "Chrome" });
  } else if (platform === "darwin") {
    out.push({ path: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", source: "Chrome" });
    out.push({ path: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", source: "Edge" });
  } else {
    out.push({ path: "/usr/bin/google-chrome", source: "Chrome" }, { path: "/usr/bin/chromium", source: "Chromium" });
  }
  return out;
}

export const findBrowser = async (opts) => firstExisting(browserCandidates(opts));
