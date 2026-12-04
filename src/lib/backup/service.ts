import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, lstat, mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { demoDataRoot } from "../demos/codex-server";
import { logEvent } from "../logging/logger";

/**
 * Backups locais do Sellora. Cada backup é uma pasta <raiz>/<id> com:
 * - crm.json: o banco do CRM exportado pela janela (localStorage ou Supabase);
 * - storage.json: outras chaves "sellora*" do navegador (histórico da prospecção, cópias de recuperação…);
 * - files/: cópia de <dados> (demos V6, imagens, jobs, publicações), sem a pasta temporária `workspace`;
 * - manifest.json: tamanho e SHA-256 de cada arquivo, para verificar a integridade antes de restaurar.
 *
 * A pasta é escrita como `<id>.partial` e só renomeada no fim: não existe backup pela metade na lista.
 * Restaurar arquivos nunca sobrescreve nem apaga: só acrescenta o que falta e relata conflitos.
 */

export const BACKUP_FORMAT = "sellora-backup";
export const BACKUP_FORMAT_VERSION = 1;
const MANIFEST = "manifest.json";
const SETTINGS = "settings.json";

export const backupKinds = ["auto", "manual", "safety"] as const;
export type BackupKind = (typeof backupKinds)[number];

const ID_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-(auto|manual|safety)(?:-\d{1,3})?$/;
export const backupIdSchema = z.string().regex(ID_PATTERN, "Identificador de backup inválido.");

/** Pastas e arquivos de <dados> que nunca entram no backup (temporários ou credenciais). */
/** `logs` fica de fora: registro técnico local, não é dado do usuário. */
const SKIP_DIRS = new Set(["workspace", ".claude", ".codex", "node_modules", "logs"]);
const SKIP_FILE = /(^\.env)|(\.env$)|(^auth\.json$)|(credentials)/i;

export const backupRoot = () =>
  path.resolve(/*turbopackIgnore: true*/ process.env.SELLORA_BACKUP_DIR || path.join(process.cwd(), ".sellora-backups"));

export const backupSettingsSchema = z.object({
  enabled: z.boolean(),
  intervalHours: z.number().int().min(1).max(24 * 30),
  keepAuto: z.number().int().min(1).max(200),
});
export type BackupSettings = z.infer<typeof backupSettingsSchema>;
export const defaultBackupSettings: BackupSettings = { enabled: true, intervalHours: 24, keepAuto: 14 };
/** Backups de segurança (feitos antes de restaurar ou apagar) mantidos; os manuais nunca são apagados pelo app. */
const KEEP_SAFETY = 10;

const manifestFileSchema = z.object({ path: z.string().min(1).max(500), size: z.number().int().nonnegative(), sha256: z.string().regex(/^[a-f0-9]{64}$/) });
const countsSchema = z.record(z.string(), z.number().int().nonnegative());
export const manifestSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.literal(BACKUP_FORMAT_VERSION),
  id: backupIdSchema,
  kind: z.enum(backupKinds),
  createdAt: z.string(),
  appVersion: z.string().max(40),
  mode: z.enum(["local", "supabase"]),
  counts: countsSchema,
  totalBytes: z.number().int().nonnegative(),
  files: z.array(manifestFileSchema),
});
export type BackupManifest = z.infer<typeof manifestSchema>;

export const createBackupInputSchema = z.object({
  kind: z.enum(backupKinds),
  mode: z.enum(["local", "supabase"]),
  appVersion: z.string().max(40).default(""),
  crm: z.looseObject({ version: z.number(), leads: z.array(z.unknown()) }),
  storage: z.record(z.string().max(200), z.string()).default({}),
});
export type CreateBackupInput = z.input<typeof createBackupInputSchema>;

export interface BackupSummary {
  id: string;
  kind: BackupKind;
  createdAt: string;
  appVersion: string;
  mode: "local" | "supabase";
  counts: Record<string, number>;
  totalBytes: number;
  fileCount: number;
}

export interface VerifyResult {
  ok: boolean;
  checkedFiles: number;
  problems: string[];
}

export class BackupError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/* ───────────────────────────── utilidades ───────────────────────────── */

const exists = (p: string) => stat(p).then(() => true, () => false);

function hashFile(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file).on("data", (chunk) => hash.update(chunk)).on("error", reject).on("end", () => resolve(hash.digest("hex")));
  });
}

/** Caminho relativo seguro (sem `..`, absoluto ou unidade) resolvido dentro de `base`. */
export function resolveInside(base: string, relative: string): string | null {
  if (!relative || relative.includes("\0") || path.isAbsolute(relative) || /^[a-zA-Z]:/.test(relative)) return null;
  const parts = relative.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  const target = path.resolve(base, ...parts);
  const root = path.resolve(base);
  return target.startsWith(root + path.sep) ? target : null;
}

function makeId(kind: BackupKind, now: Date): string {
  return `${now.toISOString().replace(/[:.]/g, "-")}-${kind}`;
}

async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const out: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || /\.(tmp|partial)(-\d+)?$/.test(entry.name) || entry.name.includes(".tmp-")) continue;
      out.push(...(await listFiles(path.join(dir, entry.name), rel)));
    } else if (entry.isFile() && !SKIP_FILE.test(entry.name)) {
      out.push(rel);
    }
    // Links simbólicos e outros tipos não são seguidos.
  }
  return out;
}

/* ───────────────────────────── configuração ───────────────────────────── */

export async function readBackupSettings(): Promise<BackupSettings> {
  try {
    const parsed = backupSettingsSchema.safeParse(JSON.parse(await readFile(path.join(backupRoot(), SETTINGS), "utf8")));
    return parsed.success ? parsed.data : defaultBackupSettings;
  } catch {
    return defaultBackupSettings;
  }
}

export async function writeBackupSettings(value: unknown): Promise<BackupSettings> {
  const parsed = backupSettingsSchema.safeParse(value);
  if (!parsed.success) throw new BackupError("Configuração de backup inválida.");
  await mkdir(backupRoot(), { recursive: true });
  const file = path.join(backupRoot(), SETTINGS);
  await writeFile(`${file}.tmp`, JSON.stringify(parsed.data, null, 2));
  await rename(`${file}.tmp`, file);
  return parsed.data;
}

/* ───────────────────────────── leitura ───────────────────────────── */

async function readManifest(id: string): Promise<BackupManifest> {
  const dir = path.join(backupRoot(), backupIdSchema.parse(id));
  let raw: string;
  try {
    raw = await readFile(path.join(dir, MANIFEST), "utf8");
  } catch {
    throw new BackupError("Backup não encontrado.", 404);
  }
  let parsed;
  try {
    parsed = manifestSchema.safeParse(JSON.parse(raw));
  } catch {
    throw new BackupError("O manifesto do backup está ilegível.", 422);
  }
  if (!parsed.success || parsed.data.id !== id) throw new BackupError("O manifesto do backup é inválido.", 422);
  return parsed.data;
}

const summarize = (m: BackupManifest): BackupSummary => ({
  id: m.id, kind: m.kind, createdAt: m.createdAt, appVersion: m.appVersion, mode: m.mode, counts: m.counts, totalBytes: m.totalBytes,
  fileCount: m.files.filter((f) => f.path.startsWith("files/")).length,
});

/** Pasta na raiz dos backups que não vira backup utilizável (gravação interrompida ou manifesto ruim). */
export interface IgnoredBackupFolder {
  name: string;
  reason: "incompleto" | "ilegivel";
}

/** Backups utilizáveis (do mais novo ao mais antigo) e pastas ignoradas, sem abrir os arquivos de cada um. */
export async function scanBackups(): Promise<{ backups: BackupSummary[]; ignored: IgnoredBackupFolder[] }> {
  let dirs: string[];
  try {
    dirs = (await readdir(backupRoot(), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return { backups: [], ignored: [] };
  }
  const backups: BackupSummary[] = [];
  const ignored: IgnoredBackupFolder[] = [];
  for (const name of dirs.sort()) {
    if (/\.partial(-\d+)?$/.test(name) && ID_PATTERN.test(name.replace(/\.partial(-\d+)?$/, ""))) {
      ignored.push({ name, reason: "incompleto" });
      continue;
    }
    if (!ID_PATTERN.test(name)) continue;
    try {
      backups.push(summarize(await readManifest(name)));
    } catch {
      ignored.push({ name, reason: "ilegivel" });
    }
  }
  return { backups: backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), ignored };
}

export async function listBackups(): Promise<BackupSummary[]> {
  return (await scanBackups()).backups;
}

/** Espaço livre no disco da pasta de backups (sobe até a primeira pasta que existe); null se o sistema não informar. */
export async function freeDiskBytes(dir = backupRoot()): Promise<number | null> {
  let current = path.resolve(dir);
  for (let i = 0; i < 32; i++) {
    try {
      const info = await statfs(/*turbopackIgnore: true*/ current);
      return Number(info.bavail) * Number(info.bsize);
    } catch (error) {
      const parent = path.dirname(current);
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || parent === current) return null;
      current = parent;
    }
  }
  return null;
}

/** Alerta de espaço: menos de 1 GB livre ou menos que três backups do tamanho do último. */
export function lowDiskSpace(freeBytes: number | null, lastBackupBytes: number): boolean {
  return freeBytes !== null && freeBytes < Math.max(1024 ** 3, lastBackupBytes * 3);
}

export async function backupStatus(now = new Date()) {
  const [settings, scan, freeBytes] = await Promise.all([readBackupSettings(), scanBackups(), freeDiskBytes()]);
  const { backups, ignored } = scan;
  const lastAuto = backups.find((b) => b.kind === "auto") ?? null;
  const last = backups[0] ?? null;
  const due = settings.enabled && (!lastAuto || now.getTime() - Date.parse(lastAuto.createdAt) >= settings.intervalHours * 3_600_000);
  const nextAutoAt = settings.enabled && lastAuto && !due ? new Date(Date.parse(lastAuto.createdAt) + settings.intervalHours * 3_600_000).toISOString() : null;
  const usedBytes = backups.reduce((s, b) => s + b.totalBytes, 0);
  return { root: backupRoot(), settings, backups, lastAuto, last, due, nextAutoAt, ignored, usedBytes, freeBytes, lowDisk: lowDiskSpace(freeBytes, last?.totalBytes ?? 0) };
}

/** Recalcula tamanho e SHA-256 de cada arquivo e confere se o CRM é legível. */
export async function verifyBackup(id: string): Promise<VerifyResult> {
  const manifest = await readManifest(id);
  const dir = path.join(backupRoot(), id);
  const problems: string[] = [];
  for (const file of manifest.files) {
    const target = resolveInside(dir, file.path);
    if (!target) { problems.push(`Caminho inválido no manifesto: ${file.path}`); continue; }
    try {
      const info = await stat(/*turbopackIgnore: true*/ target);
      if (info.size !== file.size) { problems.push(`Tamanho diferente: ${file.path}`); continue; }
      if ((await hashFile(target)) !== file.sha256) problems.push(`Conteúdo alterado: ${file.path}`);
    } catch {
      problems.push(`Arquivo ausente: ${file.path}`);
    }
  }
  if (!manifest.files.some((f) => f.path === "crm.json")) problems.push("O backup não contém crm.json.");
  else if (!problems.some((p) => p.endsWith("crm.json"))) {
    try {
      const crm = JSON.parse(await readFile(path.join(dir, "crm.json"), "utf8"));
      if (!crm || typeof crm.version !== "number" || !Array.isArray(crm.leads)) problems.push("crm.json não tem o formato do CRM.");
    } catch {
      problems.push("crm.json está ilegível.");
    }
  }
  return { ok: problems.length === 0, checkedFiles: manifest.files.length, problems };
}

/** Dados do navegador de um backup íntegro (recusa se a verificação falhar). */
export async function readBackupData(id: string): Promise<{ manifest: BackupSummary; crm: unknown; storage: Record<string, string> }> {
  const check = await verifyBackup(id);
  if (!check.ok) throw new BackupError(`Backup com problemas de integridade: ${check.problems.slice(0, 3).join("; ")}`, 422);
  const dir = path.join(backupRoot(), id);
  const crm = JSON.parse(await readFile(path.join(dir, "crm.json"), "utf8"));
  let storage: Record<string, string> = {};
  try {
    const parsed = z.record(z.string(), z.string()).safeParse(JSON.parse(await readFile(path.join(dir, "storage.json"), "utf8")));
    if (parsed.success) storage = parsed.data;
  } catch {
    /* backup sem storage.json */
  }
  return { manifest: summarize(await readManifest(id)), crm, storage };
}

/* ───────────────────────────── escrita ───────────────────────────── */

let running: Promise<unknown> = Promise.resolve();
/** Uma operação de escrita por vez (backup automático e manual não se cruzam). */
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = running.then(task, task);
  running = next.catch(() => undefined);
  return next;
}

function countRecords(crm: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of ["leads", "clients", "projects", "proposals", "transactions", "activities"]) {
    const value = crm[key];
    if (Array.isArray(value)) out[key] = value.length;
  }
  return out;
}

export function createBackup(input: CreateBackupInput, now = new Date()): Promise<BackupSummary> {
  const parsed = createBackupInputSchema.safeParse(input);
  if (!parsed.success) return Promise.reject(new BackupError("Dados do backup inválidos."));
  return exclusive(() => writeBackup(parsed.data, now));
}

async function writeBackup(input: z.output<typeof createBackupInputSchema>, now: Date): Promise<BackupSummary> {
  const root = backupRoot();
  await mkdir(root, { recursive: true });
  let id = makeId(input.kind, now);
  for (let n = 2; (await exists(path.join(root, id))) || (await exists(path.join(root, `${id}.partial`))); n++) {
    if (n > 999) throw new BackupError("Muitos backups no mesmo instante.", 409);
    id = `${makeId(input.kind, now)}-${n}`;
  }
  const staging = path.join(root, `${id}.partial`);
  const files: BackupManifest["files"] = [];
  try {
    await mkdir(staging, { recursive: true });
    const writeJson = async (name: string, value: unknown) => {
      const data = Buffer.from(JSON.stringify(value, null, 2));
      await writeFile(path.join(staging, name), data);
      files.push({ path: name, size: data.length, sha256: createHash("sha256").update(data).digest("hex") });
    };
    await writeJson("crm.json", input.crm);
    await writeJson("storage.json", input.storage);

    const source = demoDataRoot();
    // A pasta de backups nunca é copiada para dentro de si mesma.
    const skipRoot = path.relative(source, root);
    for (const rel of await listFiles(source)) {
      if (skipRoot && !skipRoot.startsWith("..") && (rel === skipRoot || rel.startsWith(`${skipRoot.split(path.sep).join("/")}/`))) continue;
      const from = path.join(source, ...rel.split("/"));
      if ((await lstat(from)).isSymbolicLink()) continue;
      const to = path.join(staging, "files", ...rel.split("/"));
      await mkdir(path.dirname(to), { recursive: true });
      await copyFile(from, to);
      // O hash é do que foi gravado no backup, não do original.
      files.push({ path: `files/${rel}`, size: (await stat(to)).size, sha256: await hashFile(to) });
    }

    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      id,
      kind: input.kind,
      createdAt: now.toISOString(),
      appVersion: input.appVersion,
      mode: input.mode,
      counts: countRecords(input.crm),
      totalBytes: files.reduce((s, f) => s + f.size, 0),
      files,
    };
    await writeFile(path.join(staging, MANIFEST), JSON.stringify(manifest, null, 2));
    await rename(staging, path.join(root, id));
    const summary = summarize(manifest);
    void logEvent("info", "backup", "backup_criado", { fields: { id, kind: input.kind, mode: input.mode, files: summary.fileCount, bytes: summary.totalBytes } });
    await rotate();
    return summary;
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    void logEvent("error", "backup", "backup_falhou", { error, fields: { id, kind: input.kind } });
    if (error instanceof BackupError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    throw new BackupError(
      code === "ENOSPC" ? "Sem espaço em disco para o backup. Nada foi alterado." : `Não foi possível gravar o backup (${code ?? "erro de arquivo"}). Nada foi alterado.`,
      500,
    );
  }
}

/** Mantém os N automáticos e os últimos de segurança mais recentes. Manuais nunca são apagados. */
async function rotate() {
  const settings = await readBackupSettings();
  const backups = await listBackups();
  const remove = [
    ...backups.filter((b) => b.kind === "auto").slice(settings.keepAuto),
    ...backups.filter((b) => b.kind === "safety").slice(KEEP_SAFETY),
  ];
  for (const b of remove) await rm(path.join(backupRoot(), b.id), { recursive: true, force: true });
  if (remove.length) void logEvent("info", "backup", "rotacao", { fields: { removed: remove.map((b) => b.id), keepAuto: settings.keepAuto } });
}

/**
 * Devolve à pasta de dados os arquivos do backup que faltam. Nunca sobrescreve: um arquivo existente
 * com conteúdo diferente vira conflito e continua como está.
 */
export function restoreBackupFiles(id: string): Promise<{ added: number; unchanged: number; conflicts: string[] }> {
  return exclusive(async () => {
    const check = await verifyBackup(id);
    if (!check.ok) throw new BackupError(`Backup com problemas de integridade: ${check.problems.slice(0, 3).join("; ")}`, 422);
    const manifest = await readManifest(id);
    const dir = path.join(backupRoot(), id);
    const target = demoDataRoot();
    let added = 0;
    let unchanged = 0;
    const conflicts: string[] = [];
    for (const file of manifest.files) {
      if (!file.path.startsWith("files/")) continue;
      const rel = file.path.slice("files/".length);
      const from = resolveInside(dir, file.path);
      const to = resolveInside(target, rel);
      if (!from || !to) { conflicts.push(rel); continue; }
      if (await exists(to)) {
        if ((await hashFile(to)) === file.sha256) unchanged++;
        else conflicts.push(rel);
        continue;
      }
      await mkdir(path.dirname(to), { recursive: true });
      try {
        await copyFile(from, to, constants.COPYFILE_EXCL);
        added++;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") conflicts.push(rel);
        else throw error;
      }
    }
    void logEvent(conflicts.length ? "warn" : "info", "backup", "arquivos_restaurados", { fields: { id, added, unchanged, conflicts: conflicts.length } });
    return { added, unchanged, conflicts };
  });
}
