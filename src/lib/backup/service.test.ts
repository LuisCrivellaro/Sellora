import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyDatabase } from "../data/seed";
import { flushLogsForTests, readRecentLogs } from "../logging/logger";
import {
  backupStatus,
  createBackup,
  freeDiskBytes,
  listBackups,
  lowDiskSpace,
  readBackupData,
  resolveInside,
  restoreBackupFiles,
  verifyBackup,
  writeBackupSettings,
} from "./service";

let base: string;
let dataDir: string;
let backupDir: string;

const crm = () => ({ ...createEmptyDatabase(), leads: [{ id: "l1", name: "Padaria Teste Sellora" }] });

async function seedData() {
  await mkdir(path.join(dataDir, "sites", "abc", "files"), { recursive: true });
  await writeFile(path.join(dataDir, "sites", "abc", "files", "index.html"), "<h1>demo</h1>");
  await mkdir(path.join(dataDir, "jobs"), { recursive: true });
  await writeFile(path.join(dataDir, "jobs", "j1.json"), '{"status":"done"}');
  await mkdir(path.join(dataDir, "workspace", "tmp"), { recursive: true });
  await writeFile(path.join(dataDir, "workspace", "tmp", "draft.txt"), "temporário");
  await writeFile(path.join(dataDir, "sellora.env"), "COOLIFY_API_TOKEN=segredo");
}

beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "sellora-backup-"));
  dataDir = path.join(base, "dados");
  backupDir = path.join(base, "backups");
  vi.stubEnv("SELLORA_DATA_DIR", dataDir);
  vi.stubEnv("SELLORA_BACKUP_DIR", backupDir);
  await seedData();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(base, { recursive: true, force: true });
});

describe("backups locais", () => {
  it("grava CRM, chaves do navegador e arquivos, sem temporários nem credenciais", async () => {
    const summary = await createBackup({ kind: "manual", mode: "local", appVersion: "1.7", crm: crm(), storage: { "sellora.prospect.v1": "{}" } });
    expect(summary.counts.leads).toBe(1);
    expect(summary.fileCount).toBe(2);
    const manifest = JSON.parse(await readFile(path.join(backupDir, summary.id, "manifest.json"), "utf8"));
    const paths = manifest.files.map((f: { path: string }) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["crm.json", "storage.json", "files/jobs/j1.json", "files/sites/abc/files/index.html"]));
    expect(paths.some((p: string) => p.includes("workspace") || p.includes("sellora.env"))).toBe(false);
    expect((await readdir(backupDir)).some((n) => n.endsWith(".partial"))).toBe(false);
  });

  it("verifica integridade e detecta arquivo alterado ou ausente", async () => {
    const { id } = await createBackup({ kind: "manual", mode: "local", crm: crm() });
    expect(await verifyBackup(id)).toMatchObject({ ok: true, problems: [] });
    await writeFile(path.join(backupDir, id, "files", "jobs", "j1.json"), '{"status":"alterado"}');
    await rm(path.join(backupDir, id, "files", "sites", "abc", "files", "index.html"));
    const check = await verifyBackup(id);
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toMatch(/j1\.json/);
    expect(check.problems.join(" ")).toMatch(/index\.html/);
    await expect(readBackupData(id)).rejects.toThrow(/integridade/);
  });

  it("devolve os dados de um backup íntegro", async () => {
    const original = crm();
    const { id } = await createBackup({ kind: "manual", mode: "local", crm: original, storage: { "sellora.x": "1" } });
    const data = await readBackupData(id);
    expect(data.crm).toEqual(original);
    expect(data.storage).toEqual({ "sellora.x": "1" });
  });

  it("restaurar arquivos só acrescenta o que falta e nunca sobrescreve", async () => {
    const { id } = await createBackup({ kind: "manual", mode: "local", crm: crm() });
    await rm(path.join(dataDir, "sites"), { recursive: true });
    await writeFile(path.join(dataDir, "jobs", "j1.json"), '{"status":"mais recente"}');
    const result = await restoreBackupFiles(id);
    expect(result).toEqual({ added: 1, unchanged: 0, conflicts: ["jobs/j1.json"] });
    expect(await readFile(path.join(dataDir, "sites", "abc", "files", "index.html"), "utf8")).toBe("<h1>demo</h1>");
    expect(await readFile(path.join(dataDir, "jobs", "j1.json"), "utf8")).toBe('{"status":"mais recente"}');
    expect(await restoreBackupFiles(id)).toEqual({ added: 0, unchanged: 1, conflicts: ["jobs/j1.json"] });
  });

  it("mantém só os N automáticos mais recentes e preserva os manuais", async () => {
    await writeBackupSettings({ enabled: true, intervalHours: 24, keepAuto: 2 });
    const t = Date.parse("2026-12-01T10:00:00.000Z");
    const manual = await createBackup({ kind: "manual", mode: "local", crm: crm() }, new Date(t));
    for (let i = 1; i <= 4; i++) await createBackup({ kind: "auto", mode: "local", crm: crm() }, new Date(t + i * 60_000));
    const list = await listBackups();
    expect(list.filter((b) => b.kind === "auto")).toHaveLength(2);
    expect(list.some((b) => b.id === manual.id)).toBe(true);
  });

  it("status indica quando o automático está vencido", async () => {
    const now = new Date("2026-12-03T12:00:00.000Z");
    expect((await backupStatus(now)).due).toBe(true);
    await createBackup({ kind: "auto", mode: "local", crm: crm() }, new Date("2026-12-03T06:00:00.000Z"));
    expect((await backupStatus(now)).due).toBe(false);
    expect((await backupStatus(new Date("2026-12-04T07:00:00.000Z"))).due).toBe(true);
    await writeBackupSettings({ enabled: false, intervalHours: 24, keepAuto: 14 });
    expect((await backupStatus(new Date("2026-12-09T00:00:00.000Z"))).due).toBe(false);
  });

  it("status mostra espaço usado e livre, próximo automático e pastas ignoradas", async () => {
    const a = await createBackup({ kind: "auto", mode: "local", crm: crm() }, new Date("2026-12-03T06:00:00.000Z"));
    const b = await createBackup({ kind: "manual", mode: "local", crm: crm() }, new Date("2026-12-03T07:00:00.000Z"));
    // Gravação interrompida e manifesto corrompido: não viram backup, mas aparecem como ignorados.
    await mkdir(path.join(backupDir, "2026-12-03T08-00-00-000Z-manual.partial"), { recursive: true });
    await mkdir(path.join(backupDir, "2026-12-03T09-00-00-000Z-auto"), { recursive: true });
    await writeFile(path.join(backupDir, "2026-12-03T09-00-00-000Z-auto", "manifest.json"), "{ruim");
    await mkdir(path.join(backupDir, "outra-pasta"), { recursive: true });
    const status = await backupStatus(new Date("2026-12-03T12:00:00.000Z"));
    expect(status.backups.map((x) => x.id)).toEqual([b.id, a.id]);
    expect(status.ignored).toEqual([
      { name: "2026-12-03T08-00-00-000Z-manual.partial", reason: "incompleto" },
      { name: "2026-12-03T09-00-00-000Z-auto", reason: "ilegivel" },
    ]);
    expect(status.usedBytes).toBe(a.totalBytes + b.totalBytes);
    expect(status.nextAutoAt).toBe("2026-12-04T06:00:00.000Z");
    expect(typeof status.freeBytes).toBe("number");
    expect(status.freeBytes).toBeGreaterThan(0);
    // Pasta que ainda não existe: mede o disco da primeira pasta acima dela.
    expect(await freeDiskBytes(path.join(base, "nao", "existe"))).toBeGreaterThan(0);
  });

  it("alerta de pouco espaço: menos de 1 GB ou de três backups", () => {
    expect(lowDiskSpace(null, 10)).toBe(false);
    expect(lowDiskSpace(512 * 1024 ** 2, 1)).toBe(true);
    expect(lowDiskSpace(5 * 1024 ** 3, 2 * 1024 ** 3)).toBe(true);
    expect(lowDiskSpace(5 * 1024 ** 3, 1024 ** 3)).toBe(false);
  });

  it("registra criação e rotação no log técnico, sem copiar os logs para o backup", async () => {
    vi.stubEnv("SELLORA_LOG_DIR", path.join(dataDir, "logs"));
    await flushLogsForTests();
    await writeBackupSettings({ enabled: true, intervalHours: 24, keepAuto: 1 });
    await createBackup({ kind: "auto", mode: "local", crm: crm() }, new Date("2026-12-01T06:00:00.000Z"));
    await flushLogsForTests();
    const second = await createBackup({ kind: "auto", mode: "local", crm: crm() }, new Date("2026-12-02T06:00:00.000Z"));
    await flushLogsForTests();
    const events = (await readRecentLogs({ source: "backup", days: 14 })).entries;
    expect(events.map((e) => e.event)).toEqual(["rotacao", "backup_criado", "backup_criado"]);
    expect(events[1].fields).toMatchObject({ id: second.id, kind: "auto", mode: "local" });
    const manifest = JSON.parse(await readFile(path.join(backupDir, second.id, "manifest.json"), "utf8"));
    expect(manifest.files.some((f: { path: string }) => f.path.startsWith("files/logs/"))).toBe(false);
    expect(manifest.files.some((f: { path: string }) => f.path === "files/jobs/j1.json")).toBe(true);
  });

  it("dois backups simultâneos não colidem", async () => {
    const now = new Date("2026-12-03T12:00:00.000Z");
    const [a, b] = await Promise.all([createBackup({ kind: "manual", mode: "local", crm: crm() }, now), createBackup({ kind: "manual", mode: "local", crm: crm() }, now)]);
    expect(a.id).not.toBe(b.id);
    expect((await verifyBackup(a.id)).ok && (await verifyBackup(b.id)).ok).toBe(true);
  });

  it("recusa entrada inválida e ids fora do padrão", async () => {
    await expect(createBackup({ kind: "manual", mode: "local", crm: { foo: 1 } as never })).rejects.toThrow(/inválidos/);
    await expect(verifyBackup("../../etc")).rejects.toThrow();
  });

  it("manifesto adulterado com caminho para fora da pasta é recusado", async () => {
    const { id } = await createBackup({ kind: "manual", mode: "local", crm: crm() });
    const file = path.join(backupDir, id, "manifest.json");
    const manifest = JSON.parse(await readFile(file, "utf8"));
    manifest.files.push({ path: "files/../../fora.txt", size: 1, sha256: "a".repeat(64) });
    await writeFile(file, JSON.stringify(manifest));
    const check = await verifyBackup(id);
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toMatch(/Caminho inválido/);
  });

  it("resolveInside barra travessia de diretório", () => {
    expect(resolveInside("/a/b", "c/d.txt")).toBe(path.resolve("/a/b/c/d.txt"));
    for (const bad of ["../x", "c/../../x", "/etc/passwd", "C:/x", "", "c//d"]) expect(resolveInside("/a/b", bad)).toBeNull();
  });
});
