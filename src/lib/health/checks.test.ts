import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { countDemoJobs, probeWritable, runHealthChecks, type HealthDeps } from "./checks";

const NOW = new Date("2026-12-03T12:00:00.000Z");

const healthy = (over: Partial<HealthDeps> = {}): HealthDeps => ({
  now: () => NOW,
  dataDir: () => "/dados",
  backupDir: async () => ({ root: "/backups", lastAuto: "2026-12-03T06:00:00.000Z", enabled: true, intervalHours: 24 }),
  freeBytes: async () => 50 * 1024 ** 3,
  writable: async () => null,
  claude: async () => ({ available: true, message: "Login com assinatura Claude." }),
  codex: async () => ({ path: "C:/codex.exe", version: "0.98.0" }),
  browser: async () => "C:/Edge/msedge.exe",
  dns: async () => true,
  demoJobs: async () => ({ completed: 4 }),
  prospectJobs: () => 0,
  recentErrors: async () => ({ count: 0, last: null }),
  supabase: () => false,
  cloudAi: () => false,
  ...over,
});

const byId = async (deps: HealthDeps) => Object.fromEntries((await runHealthChecks(deps)).checks.map((c) => [c.id, c]));

describe("painel de saúde", () => {
  it("tudo certo: sem avisos nem erros", async () => {
    const report = await runHealthChecks(healthy());
    expect(report.summary).toMatchObject({ aviso: 0, erro: 0 });
    expect(report.checks.map((c) => c.id)).toEqual(["servidor", "modo", "ia-nuvem", "dados", "backups", "disco", "claude", "codex", "navegador", "internet", "jobs", "prospeccao", "registros"]);
    expect(report.at).toBe(NOW.toISOString());
  });

  it("disco cheio, pasta sem permissão e sem internet viram erro ou aviso com o que fazer", async () => {
    const c = await byId(healthy({
      writable: async (dir) => (dir === "/dados" ? "ENOSPC" : "EACCES"),
      freeBytes: async () => 100 * 1024 ** 2,
      dns: async () => false,
    }));
    expect(c.dados).toMatchObject({ level: "erro" });
    expect(c.dados.detail).toContain("disco cheio");
    expect(c.backups).toMatchObject({ level: "erro" });
    expect(c.backups.detail).toContain("sem permissão de escrita");
    expect(c.disco).toMatchObject({ level: "erro" });
    expect(c.internet).toMatchObject({ level: "aviso" });
    expect(c.internet.action).toContain("o CRM e os backups continuam");
  });

  it("ferramentas ausentes e falhas das consultas não derrubam o painel", async () => {
    const c = await byId(healthy({
      claude: async () => { throw new Error("spawn ENOENT"); },
      codex: async () => null,
      browser: async () => null,
      backupDir: async () => { throw new Error("EIO"); },
      recentErrors: async () => ({ count: 2, last: "backup: ENOSPC" }),
    }));
    expect(c.claude).toMatchObject({ level: "aviso" });
    expect(c.codex).toMatchObject({ level: "aviso" });
    expect(c.navegador).toMatchObject({ level: "erro" });
    expect(c.backups).toMatchObject({ level: "erro" });
    expect(c.registros.detail).toContain("2 erro(s)");
  });

  it("backup atrasado, jobs interrompidos e nada de segredo no texto", async () => {
    process.env.SELLORA_ANTHROPIC_API_KEY_TEST = "nao-aparece";
    const c = await byId(healthy({
      backupDir: async () => ({ root: "/backups", lastAuto: "2026-11-30T06:00:00.000Z", enabled: true, intervalHours: 24 }),
      demoJobs: async () => ({ completed: 2, running: 1, paused: 1 }),
      supabase: () => true,
      cloudAi: () => true,
    }));
    expect(c.backups).toMatchObject({ level: "aviso" });
    expect(c.backups.detail).toContain("há 3 dias");
    expect(c.jobs).toMatchObject({ level: "aviso" });
    expect(c.jobs.detail).toContain("1 interrompidas");
    expect(c.modo.detail).toContain("Supabase configurado");
    expect(c["ia-nuvem"].detail).toContain("nunca é mostrado");
    expect(JSON.stringify(c)).not.toContain("nao-aparece");
    delete process.env.SELLORA_ANTHROPIC_API_KEY_TEST;
  });
});

describe("verificações de arquivo", () => {
  it("testa a escrita e conta os jobs gravados por status", async () => {
    const base = await mkdtemp(path.join(tmpdir(), "sellora-health-"));
    expect(await probeWritable(path.join(base, "nova"))).toBeNull();
    await writeFile(path.join(base, "arquivo"), "x");
    expect(await probeWritable(path.join(base, "arquivo", "sub"))).not.toBeNull();
    await mkdir(path.join(base, "jobs"));
    await writeFile(path.join(base, "jobs", "6f1c2f0e-4c1a-4b7e-9a51-2a0f3c5d7e81.json"), JSON.stringify({ status: "running" }));
    await writeFile(path.join(base, "jobs", "7f1c2f0e-4c1a-4b7e-9a51-2a0f3c5d7e81.json"), "{corrompido");
    await writeFile(path.join(base, "jobs", "nao-e-job.json"), JSON.stringify({ status: "completed" }));
    expect(await countDemoJobs(base)).toEqual({ running: 1, ilegivel: 1 });
  });
});
