#!/usr/bin/env node
// Diagnóstico do ambiente local do Sellora: `npm run doctor`.
// Confere Node, dependências, Claude Code, Codex, navegador do QA, configuração local e pastas de dados.
// Não instala nada, não faz login e não imprime valores de variáveis (só nomes). A única escrita é criar
// as pastas de dados e de backups quando faltam, para conferir a permissão de gravação.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { access, constants, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { browserCandidates, claudeCandidates, codexCandidates, firstExisting } from "../src/lib/demos/cli-locations.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const results = [];
const add = (level, title, detail = "", fix = "") => results.push({ level, title, detail, fix });

function run(file, args, timeout = 15_000) {
  const r = spawnSync(file, args, { encoding: "utf8", timeout, windowsHide: true, env: { ...process.env, ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "" } });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}`.trim(), err: `${r.stderr ?? ""}`.trim(), error: r.error };
}

// 1. Node
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 9)) add("fail", `Node ${process.versions.node}`, "O Next.js 16 exige Node 20.9 ou mais novo.", "Instale o Node 24 LTS (nodejs.org).");
else if (major !== 24) add("warn", `Node ${process.versions.node}`, "O projeto foi validado com Node 24.", "Prefira o Node 24 LTS.");
else add("ok", `Node ${process.versions.node}`);

// 2. Dependências
if (!existsSync(path.join(root, "node_modules", "next", "package.json"))) add("fail", "Dependências não instaladas", "", "Rode npm ci na pasta do projeto.");
else {
  const lockNext = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8")).packages?.["node_modules/next"]?.version;
  const installed = JSON.parse(readFileSync(path.join(root, "node_modules", "next", "package.json"), "utf8")).version;
  if (lockNext && lockNext !== installed) add("warn", "Dependências desatualizadas", `next ${installed} instalado, ${lockNext} no package-lock.`, "Rode npm ci.");
  else add("ok", "Dependências instaladas");
}

// 3. Claude Code (textos e código das demos)
const claude = await firstExisting(await claudeCandidates());
if (!claude) add("warn", "Claude Code não encontrado", `Procurado em ${(await claudeCandidates()).length} lugares (PATH, ~/.local/bin, Homebrew, app Claude).`, "Instale o app Claude ou o Claude Code, ou defina SELLORA_CLAUDE_PATH.");
else {
  const version = run(claude.path, ["--version"]);
  const auth = run(claude.path, ["auth", "status"]);
  let login = "estado do login não lido";
  try {
    const parsed = JSON.parse(auth.out);
    login = !parsed.loggedIn ? "sem login" : parsed.authMethod === "claude.ai" ? "login com assinatura Claude" : `login por ${parsed.authMethod ?? "outro método"} (o gerador exige a assinatura)`;
  } catch { /* formato desconhecido */ }
  const level = login === "login com assinatura Claude" ? "ok" : "warn";
  add(level, `Claude Code ${version.out.split(/\s/)[0] || "(versão não lida)"}`, `${claude.source}: ${claude.path} · ${login}`, level === "ok" ? "" : `Rode "${claude.path}" auth login --claudeai.`);
}

// 4. Codex (imagens das demos)
const codex = await firstExisting(await codexCandidates());
if (!codex) add("warn", "Codex não encontrado", "Sem ele, as demos usam composições gráficas no lugar das imagens geradas.", "Instale o Codex (npm i -g @openai/codex) e entre com a conta ChatGPT, ou defina SELLORA_CODEX_PATH.");
else {
  const version = run(codex.path, ["--version"]);
  add("ok", `Codex ${version.out.replace(/^codex(-cli)?\s*/i, "") || "(versão não lida)"}`, `${codex.source}: ${codex.path} · o login ChatGPT e a geração de imagens são conferidos pelo app no quadro do gerador.`);
}

// 5. Navegador do QA
const browser = await firstExisting(browserCandidates());
if (browser) add("ok", `Navegador do QA: ${browser.source}`, browser.path);
else add("warn", "Navegador do QA não encontrado", "A auditoria em navegador real das demos fica desligada.", "Instale Chrome ou Edge, ou defina SELLORA_QA_BROWSER.");

// 6. Configuração local (.env.local no desenvolvimento)
const envFile = path.join(root, ".env.local");
if (!existsSync(envFile)) add("warn", ".env.local ausente", "No desenvolvimento, sem PROSPECCAO_EXECUTOR=osm a Prospecção fica desligada (o app desktop já liga sozinho).", "Copie .env.example para .env.local e preencha o necessário.");
else {
  const keys = readFileSync(envFile, "utf8").split(/\r?\n/).map((l) => /^([A-Z][A-Z0-9_]*)\s*=\s*(.+)$/.exec(l.trim())).filter(Boolean).map((m) => m[1]);
  add(keys.includes("PROSPECCAO_EXECUTOR") ? "ok" : "warn", ".env.local", keys.length ? `Chaves preenchidas: ${keys.join(", ")}` : "Nenhuma chave preenchida.", keys.includes("PROSPECCAO_EXECUTOR") ? "" : "Adicione PROSPECCAO_EXECUTOR=osm para usar a Prospecção no desenvolvimento.");
}

// 7. Pastas de dados e backups
for (const [label, dir] of [
  ["Pasta de dados das demos", process.env.SELLORA_DATA_DIR || path.join(root, ".sellora-data")],
  ["Pasta de backups", process.env.SELLORA_BACKUP_DIR || path.join(root, ".sellora-backups")],
]) {
  try {
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK);
    add("ok", label, dir);
  } catch (error) {
    add("fail", label, `${dir}: ${error.code ?? error.message}`, "Confira permissões e espaço em disco.");
  }
}

const icon = { ok: "✓", warn: "!", fail: "✗" };
console.log("Sellora · diagnóstico do ambiente\n");
for (const r of results) {
  console.log(`${icon[r.level]} ${r.title}${r.detail ? `\n    ${r.detail}` : ""}${r.fix ? `\n    → ${r.fix}` : ""}`);
}
const fails = results.filter((r) => r.level === "fail").length;
const warns = results.filter((r) => r.level === "warn").length;
console.log(`\n${fails ? `${fails} bloqueio(s)` : "Nenhum bloqueio"}${warns ? `, ${warns} aviso(s)` : ""}.`);
process.exit(fails ? 1 : 0);
