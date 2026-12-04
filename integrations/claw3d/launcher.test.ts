import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { ADAPTER_FILES, claw3dEnv, frameHeaders, installAdapterFiles, startClaw3d, writeStudioSettings } from "./launcher.mjs";

it("devolve o escritório ao andar da Sellora (perfis openclaw e demo no adaptador) sem apagar as outras preferências", () => {
  const stateDir = mkdtempSync(path.join(os.tmpdir(), "claw3d-state-"));
  mkdirSync(path.join(stateDir, "claw3d"));
  const file = path.join(stateDir, "claw3d", "settings.json");
  // Estado real observado em 2026-11-12: depois de uma falha, o Claw3D foi para o andar OpenClaw e perdeu o token do perfil demo.
  writeFileSync(file, JSON.stringify({
    version: 1, activeFloorId: "openclaw-ground", avatars: { x: { color: "red" } },
    gateway: { url: "ws://localhost:18789", token: "antigo", adapterType: "openclaw", profiles: { openclaw: { url: "ws://localhost:18789", token: "" }, demo: { url: "ws://localhost:18790", token: "" } } },
    officeFloors: { lobby: { floorId: "lobby", provider: "demo", status: "error", lastErrorCode: "GATEWAY_ERROR", lastErrorMessage: "connect failed" }, "openclaw-ground": { floorId: "openclaw-ground", provider: "openclaw", status: "error" } },
  }));
  writeStudioSettings(stateDir, { adapterPort: 18790, token: "token-da-sessao" });
  const saved = JSON.parse(readFileSync(file, "utf8"));
  expect(saved.activeFloorId).toBe("hermes-first");
  expect(saved.gateway).toMatchObject({ adapterType: "hermes", url: "ws://localhost:18790", token: "token-da-sessao", lastKnownGood: { adapterType: "hermes", token: "token-da-sessao" } });
  expect(saved.gateway.profiles.hermes).toEqual({ url: "ws://localhost:18790", token: "token-da-sessao" });
  // Nenhum perfil aponta para um servidor OpenClaw externo (18789): todos vão ao adaptador da Sellora.
  expect(saved.gateway.profiles.demo).toEqual({ url: "ws://localhost:18790", token: "token-da-sessao" });
  expect(saved.gateway.profiles.openclaw).toEqual({ url: "ws://localhost:18790", token: "token-da-sessao" });
  expect(saved.officeFloors.lobby).toMatchObject({ status: "disconnected", lastErrorCode: null });
  expect(saved.officeFloors["openclaw-ground"]).toMatchObject({ provider: "openclaw", gatewayUrl: "ws://localhost:18790", status: "disconnected" });
  expect(saved.avatars).toEqual({ x: { color: "red" } });
});

it("primeiro uso: cria a configuração mínima", () => {
  const stateDir = mkdtempSync(path.join(os.tmpdir(), "claw3d-state-"));
  writeStudioSettings(stateDir, { adapterPort: 18790, token: "t" });
  const saved = JSON.parse(readFileSync(path.join(stateDir, "claw3d", "settings.json"), "utf8"));
  expect(saved).toMatchObject({ version: 1, activeFloorId: "hermes-first", gateway: { adapterType: "hermes", token: "t" } });
});

it("proxy só libera o enquadramento para as origens locais da Sellora", () => {
  const headers = frameHeaders({ "x-frame-options": "SAMEORIGIN", "content-security-policy": "default-src 'self'; frame-ancestors 'self'; upgrade-insecure-requests" });
  expect(headers["x-frame-options"]).toBeUndefined();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'self' http://localhost:3100");
  expect(headers["content-security-policy"]).toContain("http://127.0.0.1:3187");
  expect(headers["content-security-policy"]).not.toContain("upgrade-insecure-requests");
});

it("copia adaptador e perfis dos agentes para server/ do Claw3D, sem sobrar perfil antigo", () => {
  const appDir = mkdtempSync(path.join(os.tmpdir(), "claw3d-app-"));
  const stale = path.join(appDir, "server", "sellora-agent-profiles", "antigo");
  mkdirSync(stale, { recursive: true });
  writeFileSync(path.join(stale, "SOUL.md"), "removido do repositório");
  installAdapterFiles(path.dirname(fileURLToPath(import.meta.url)), appDir);
  for (const file of ADAPTER_FILES) expect(existsSync(path.join(appDir, "server", file))).toBe(true);
  for (const agent of ["gerador-de-demos", "prospeccao", "coolify-deploy", "revisor-de-demos"]) {
    expect(existsSync(path.join(appDir, "server", "sellora-agent-profiles", agent, "IDENTITY.md"))).toBe(true);
  }
  expect(existsSync(path.join(appDir, "server", "sellora-agent-profiles", "_shared", "USER.md"))).toBe(true);
  expect(existsSync(stale)).toBe(false);
});

it("Claw3D não recebe nenhum segredo do Sellora e só roda como Node quando pedido", () => {
  const base = { PATH: "C:/bin", COOLIFY_API_URL: "https://c.example", COOLIFY_API_TOKEN: "tok", SELLORA_DEMOS_GITHUB_TOKEN: "ghp", SELLORA_ANTHROPIC_API_KEY: "sk-ant", ANTHROPIC_API_KEY: "sk", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "srv", DB_PASSWORD: "x", ELECTRON_RUN_AS_NODE: "1" };
  const forked = claw3dEnv(base, {}, { runAsNode: false });
  expect(forked).toEqual({ PATH: "C:/bin", COOLIFY_API_URL: "https://c.example" });
  expect(claw3dEnv(base, { EXTRA: "1" }, { runAsNode: true })).toEqual({ PATH: "C:/bin", COOLIFY_API_URL: "https://c.example", EXTRA: "1", ELECTRON_RUN_AS_NODE: "1" });
});

it("com fork (utilityProcess no app), inicia adaptador e escritório sem ELECTRON_RUN_AS_NODE e encerra os dois", async () => {
  const appDir = mkdtempSync(path.join(os.tmpdir(), "claw3d-app-"));
  mkdirSync(path.join(appDir, ".next"), { recursive: true });
  mkdirSync(path.join(appDir, "server"), { recursive: true });
  writeFileSync(path.join(appDir, ".next", "BUILD_ID"), "teste");
  const calls: { script: string; env: Record<string, string | undefined>; name: string; child: EventEmitter & { exitCode: number | null; killed: boolean } }[] = [];
  const fork = (script: string, options: { cwd: string; env: Record<string, string | undefined>; name: string }) => {
    const child = Object.assign(new EventEmitter(), { pid: 1000 + calls.length, exitCode: null as number | null, killed: false, stdout: new PassThrough(), stderr: new PassThrough() });
    const kill = () => { child.killed = true; child.exitCode = 0; child.emit("exit", 0); return true; };
    calls.push({ script, env: options.env, name: options.name, child });
    return Object.assign(child, { kill });
  };
  const previous = process.env.COOLIFY_API_TOKEN;
  process.env.COOLIFY_API_TOKEN = "nao-pode-vazar";
  const lines: string[] = [];
  try {
    const port = 39_000 + Math.floor(Math.random() * 500);
    const service = startClaw3d({ appDir, stateDir: path.join(appDir, "state"), bridgeUrl: "http://127.0.0.1:3187", port, adapterPort: port + 2, fork, log: (line) => lines.push(line) });
    expect(calls.map((c) => [path.relative(appDir, c.script).replaceAll("\\", "/"), c.name])).toEqual([["server/sellora-gateway-adapter.cjs", "sellora-gateway"], ["server/index.js", "claw3d"]]);
    for (const call of calls) {
      expect(call.env.ELECTRON_RUN_AS_NODE).toBeUndefined();
      expect(call.env.COOLIFY_API_TOKEN).toBeUndefined();
    }
    expect(calls[0].env.SELLORA_ADAPTER_TOKEN).toMatch(/^[\w-]{20,}$/);
    expect(calls[0].env.SELLORA_BRIDGE_URL).toBe("http://127.0.0.1:3187");
    (calls[1].child as unknown as { stdout: PassThrough }).stdout.write("pronto\n");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(lines).toContain("[claw3d] pronto");
    // Se um dos dois cai, o outro é encerrado.
    calls[0].child.exitCode = 1;
    calls[0].child.emit("exit", 1);
    await expect(service.done).resolves.toBe(1);
    expect(calls[1].child.killed).toBe(true);
  } finally {
    if (previous === undefined) delete process.env.COOLIFY_API_TOKEN; else process.env.COOLIFY_API_TOKEN = previous;
    rmSync(appDir, { recursive: true, force: true });
  }
});
