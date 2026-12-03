import { chmod, mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claudeCandidates, codexCandidates, findClaude, findCodex } from "./cli-locations.mjs";

let home: string;

async function touch(file: string, content = "#!/bin/sh\n", mtime?: Date) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
  await chmod(file, 0o755);
  if (mtime) await utimes(file, mtime, mtime);
}

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), "sellora-cli-"));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe("descoberta dos CLIs", () => {
  it("macOS: encontra a cópia mais recente do Claude Code que acompanha o app Claude", async () => {
    const root = path.join(home, "Library", "Application Support", "Claude", "claude-code");
    const old = path.join(root, "2.1.300", "aaa", "claude.app", "Contents", "MacOS", "claude");
    const recent = path.join(root, "2.1.331", "bbb", "claude.app", "Contents", "MacOS", "claude");
    await touch(old, "#!/bin/sh\n", new Date("2026-11-01"));
    await touch(recent, "#!/bin/sh\n", new Date("2026-12-01"));
    const found = await findClaude({ platform: "darwin", env: { PATH: "" }, home, nodeBin: path.join(home, "node", "bin") });
    // Plataforma simulada (darwin): o módulo junta caminhos com path.posix, inclusive quando o teste roda no Windows.
    expect(found).toEqual({ path: path.posix.join(home, "Library", "Application Support", "Claude", "claude-code", "2.1.331", "bbb", "claude.app", "Contents", "MacOS", "claude"), source: "app Claude" });
  });

  it("variável explícita e PATH têm prioridade sobre as cópias do app", async () => {
    const explicit = path.join(home, "custom", "claude");
    const inPath = path.join(home, "bin", "claude");
    await touch(explicit);
    await touch(inPath);
    await touch(path.join(home, ".local", "bin", "claude"));
    const env = { PATH: path.join(home, "bin") };
    expect((await findClaude({ platform: "darwin", env, home }))?.source).toBe("PATH");
    expect((await findClaude({ platform: "darwin", env: { ...env, SELLORA_CLAUDE_PATH: explicit }, home }))?.path).toBe(explicit);
  });

  it("Codex instalado com npm global ao lado do Node do perfil", async () => {
    const nodeBin = path.join(home, ".local", "node", "bin");
    await touch(path.join(nodeBin, "codex"));
    expect(await findCodex({ platform: "darwin", env: { PATH: "" }, home, nodeBin })).toEqual({ path: path.posix.join(nodeBin, "codex"), source: "pasta do Node (npm global)" });
  });

  it("arquivo vazio não conta como instalado", async () => {
    await touch(path.join(home, ".local", "bin", "claude"), "");
    expect(await findClaude({ platform: "linux", env: { PATH: "" }, home, nodeBin: path.join(home, "x") })).toBeNull();
  });

  it("Windows mantém PATH, instalador nativo, app Claude e extensões ChatGPT", async () => {
    const claude = await claudeCandidates({ platform: "win32", env: { PATH: "C:\\bin", APPDATA: "C:\\nao-existe" }, home: "C:\\Users\\x" });
    expect(claude.map((c) => c.path)).toEqual(["C:\\bin\\claude.exe", "C:\\Users\\x\\.local\\bin\\claude.exe"]);
    const codex = await codexCandidates({ platform: "win32", env: { PATH: "C:\\bin;D:\\tools" }, home: "C:\\Users\\x" });
    expect(codex.map((c) => c.path)).toEqual(["C:\\bin\\codex.exe", "D:\\tools\\codex.exe"]);
  });
});
