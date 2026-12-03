import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Matriz de falhas (Fase 3D). Cenários que já têm teste próprio ficam onde
 * estão e são listados em README › Testes de falha:
 * - sem internet e Overpass fora: src/lib/prospecting/osm-retry.test.ts;
 * - armazenamento do navegador cheio: src/lib/data/store.local.test.ts;
 * - sessão expirada (Supabase): src/lib/data/store.remote.test.ts;
 * - pasta sem permissão, disco cheio e sem internet no painel: src/lib/health/checks.test.ts.
 * Aqui: disco cheio no backup, CLI ausente e app fechado no meio de uma geração.
 */

const fsMock = vi.hoisted(() => ({ failCopy: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...original,
    copyFile: async (...args: Parameters<typeof original.copyFile>) => {
      if (fsMock.failCopy) throw Object.assign(new Error("ENOSPC: no space left on device, copyfile"), { code: "ENOSPC" });
      return original.copyFile(...args);
    },
  };
});
vi.mock("../demos/cli-locations.mjs", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  findClaude: async () => null,
  findCodex: async () => null,
}));

let base: string;

beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "sellora-falhas-"));
  vi.stubEnv("SELLORA_DATA_DIR", path.join(base, "dados"));
  vi.stubEnv("SELLORA_BACKUP_DIR", path.join(base, "backups"));
  vi.stubEnv("SELLORA_LOG_DIR", path.join(base, "logs"));
  vi.stubEnv("SELLORA_DEMO_CLAUDE_CONFIG_DIR", "");
  await mkdir(path.join(base, "dados", "sites", "a"), { recursive: true });
  await writeFile(path.join(base, "dados", "sites", "a", "index.html"), "<h1>demo</h1>");
  fsMock.failCopy = false;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("disco cheio durante o backup", () => {
  it("recusa com mensagem clara, não deixa backup pela metade e registra no log", async () => {
    const { createBackup, listBackups } = await import("../backup/service");
    const { flushLogsForTests, readRecentLogs } = await import("../logging/logger");
    const { createEmptyDatabase } = await import("../data/seed");
    fsMock.failCopy = true;
    await expect(createBackup({ kind: "manual", mode: "local", crm: { ...createEmptyDatabase() } })).rejects.toThrow("Sem espaço em disco para o backup. Nada foi alterado.");
    expect(await listBackups()).toEqual([]);
    expect((await readdir(path.join(base, "backups"))).filter((n) => n.endsWith(".partial"))).toEqual([]);
    await flushLogsForTests();
    const [event] = (await readRecentLogs({ minLevel: "error", source: "backup" })).entries;
    expect(event).toMatchObject({ event: "backup_falhou", error: { code: "ENOSPC" } });
    // Com espaço de novo, o próximo backup funciona.
    fsMock.failCopy = false;
    await expect(createBackup({ kind: "manual", mode: "local", crm: { ...createEmptyDatabase() } })).resolves.toMatchObject({ kind: "manual", fileCount: 1 });
  });
});

describe("ferramentas locais ausentes", () => {
  it("sem Claude Code: status indisponível com instrução, sem lançar erro", async () => {
    const { claudeTextStatus } = await import("../demos/claude-server");
    const status = await claudeTextStatus();
    expect(status.available).toBe(false);
    expect(status.message).toContain("Instale o Claude Code");
  });

  it("sem Claude, Codex e navegador o painel de saúde aponta o que instalar", async () => {
    const { runHealthChecks, defaultHealthDeps } = await import("../health/checks");
    const report = await runHealthChecks({ ...defaultHealthDeps, browser: async () => null, dns: async () => true });
    const byId = Object.fromEntries(report.checks.map((c) => [c.id, c]));
    expect(byId.claude).toMatchObject({ level: "aviso" });
    expect(byId.codex).toMatchObject({ level: "aviso" });
    expect(byId.navegador.level).toBe("erro");
    expect(byId.dados.level).toBe("ok");
  });
});

describe("app fechado no meio de uma geração de demo", () => {
  it("o job gravado como em andamento volta pausado, sem resultado pela metade", async () => {
    const { getDemoGenerationJob } = await import("../demos/generation-server");
    const id = "6f1c2f0e-4c1a-4b7e-9a51-2a0f3c5d7e81";
    await mkdir(path.join(base, "dados", "jobs"), { recursive: true });
    await writeFile(path.join(base, "dados", "jobs", `${id}.json`), JSON.stringify({ id, status: "running", phase: "Gerando imagens", error: null, result: { parcial: true } }));
    const job = await getDemoGenerationJob(id);
    expect(job).toMatchObject({ id, status: "paused", phase: "Geração pausada ao fechar o aplicativo", error: null, result: null });
    const { countDemoJobs } = await import("../health/checks");
    expect(await countDemoJobs(path.join(base, "dados"))).toEqual({ running: 1 });
  });
});
